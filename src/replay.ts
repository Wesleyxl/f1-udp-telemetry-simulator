import * as dgram from "node:dgram";
import * as path from "node:path";
import {
  asBool,
  asNumber,
  asString,
  defaultArecPath,
  parseArgs,
} from "./cli";
import {
  isArecFile,
  iterateArec,
  loadJsonl,
  readArecMeta,
} from "./format";
import type { RecordedPacket, ReplayOptions } from "./types";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function resolveOptions(argv: string[]): ReplayOptions {
  const args = parseArgs(argv);
  const file = asString(args.file, defaultArecPath("interlagos-5laps"));

  return {
    filePath: path.isAbsolute(file) ? file : path.resolve(process.cwd(), file),
    targetHost: asString(args.host, "172.23.194.78"),
    targetPort: asNumber(args.port, 20777),
    loop: asBool(args.loop, true),
    speed: asNumber(args.speed, 1),
  };
}

function printHelp(): void {
  console.log(`
Uso: pnpm replay -- [opções]

Reenvia pacotes UDP gravados como se o F1 estivesse rodando.
A API deve estar com TELEMETRY_ADAPTER=f1-udp escutando a mesma porta.

Opções:
  --file <path>   Gravação .arec (ou .jsonl legado)
  --host <ip>     Destino (padrão: 127.0.0.1)
  --port <n>      Porta destino (padrão: 20777)
  --speed <n>     Velocidade (1 = tempo real, 2 = 2x)
  --loop          Repete a gravação (padrão: true)
  --loop false    Toca uma vez e encerra
  --help

Exemplo:
  # API no ar com f1-udp, depois:
  pnpm replay -- --file recordings/interlagos-5laps.arec --loop --speed 1
`);
}

async function* packetsFromFile(
  filePath: string,
): AsyncGenerator<RecordedPacket> {
  if (isArecFile(filePath)) {
    for await (const { packet } of iterateArec(filePath)) {
      yield packet;
    }
    return;
  }

  const list = await loadJsonl(filePath);
  for (const packet of list) {
    yield packet;
  }
}

async function replayOnce(
  socket: dgram.Socket,
  options: ReplayOptions,
): Promise<{ packets: number; durationMs: number }> {
  let previousTimestamp = 0;
  let packets = 0;
  let durationMs = 0;

  for await (const packet of packetsFromFile(options.filePath)) {
    const delay = (packet.timestamp - previousTimestamp) / options.speed;
    previousTimestamp = packet.timestamp;
    durationMs = packet.timestamp;

    if (delay > 0) await sleep(delay);

    await new Promise<void>((resolve, reject) => {
      socket.send(
        packet.payload,
        options.targetPort,
        options.targetHost,
        (err) => (err ? reject(err) : resolve()),
      );
    });

    packets++;
    if (packets % 1000 === 0) {
      console.log(`  … ${packets} pacotes enviados (${(durationMs / 1000).toFixed(1)}s da gravação)`);
    }
  }

  return { packets, durationMs };
}

async function replay(options: ReplayOptions): Promise<void> {
  if (options.speed <= 0) {
    throw new Error("--speed deve ser > 0");
  }

  console.log(`Arquivo : ${options.filePath}`);
  if (isArecFile(options.filePath)) {
    const meta = readArecMeta(options.filePath);
    console.log(`Sessão  : ${meta.name}`);
    if (meta.note) console.log(`Nota    : ${meta.note}`);
    console.log(
      `Meta    : ${meta.packetCount} pacotes · ${(meta.durationMs / 1000).toFixed(1)}s`,
    );
  }
  console.log(
    `Destino : ${options.targetHost}:${options.targetPort} · speed=${options.speed}x · loop=${options.loop}`,
  );
  console.log("");

  const socket = dgram.createSocket("udp4");
  let pass = 0;

  try {
    do {
      pass++;
      console.log(`Reproduzindo (passagem #${pass})…`);
      const { packets, durationMs } = await replayOnce(socket, options);
      console.log(
        `Fim da passagem #${pass}: ${packets} pacotes · ${(durationMs / 1000).toFixed(1)}s de telemetria.`,
      );
    } while (options.loop);
  } finally {
    socket.close();
  }
}

const argv = process.argv.slice(2);
if (argv.includes("--help") || argv.includes("-h")) {
  printHelp();
  process.exit(0);
}

replay(resolveOptions(argv)).catch((err) => {
  console.error("Falha no replay:", err instanceof Error ? err.message : err);
  process.exit(1);
});
