import * as dgram from "node:dgram";
import * as path from "node:path";
import {
  asNumber,
  asString,
  defaultArecPath,
  parseArgs,
} from "./cli";
import { ArecWriter } from "./format";
import type { CaptureOptions } from "./types";

function parseForward(
  value: string | boolean | undefined,
): { host: string; port: number } | undefined {
  if (typeof value !== "string" || !value.includes(":")) return undefined;
  const [host, portStr] = value.split(":");
  const port = Number(portStr);
  if (!host || !Number.isFinite(port)) return undefined;
  return { host, port };
}

function resolveOptions(argv: string[]): CaptureOptions {
  const args = parseArgs(argv);
  const name = asString(
    args.name,
    `session-${new Date().toISOString().replace(/[:.]/g, "-")}`,
  );
  const out = asString(args.out, defaultArecPath(name));
  const forward = parseForward(args.forward);

  return {
    listenPort: asNumber(args.port, 20777),
    host: asString(args.host, "0.0.0.0"),
    outputFilePath: path.isAbsolute(out)
      ? out
      : path.resolve(process.cwd(), out),
    name,
    note: asString(
      args.note,
      "F1 UDP raw capture — use --note para pista/voltas/setup",
    ),
    forwardHost: forward?.host,
    forwardPort: forward?.port,
  };
}

function printHelp(): void {
  console.log(`
Uso: pnpm capture -- [opções]

Captura pacotes UDP brutos do F1 (formato 2025) em arquivo .arec binário.

Opções:
  --name <id>          Nome da sessão (padrão: session-<timestamp>)
  --out <path>         Arquivo de saída .arec (padrão: recordings/<name>.arec)
  --port <n>           Porta UDP de escuta (padrão: 20777)
  --host <ip>          Bind address (padrão: 0.0.0.0 — necessário no WSL2)
  --note <texto>       Metadado livre (ex.: "Interlagos 5 voltas dry")
  --forward host:port  Espelha pacotes (ex.: 127.0.0.1:20778) enquanto grava
  --help

Fluxo Interlagos 5 voltas (só gravar):
  1. F1: UDP on, Format 2025, IP = IP do WSL, Port 20777
  2. pnpm capture -- --name interlagos-5laps --note "Interlagos · 5 voltas"
  3. Complete as 5 voltas → Ctrl+C
  4. pnpm replay -- --file recordings/interlagos-5laps.arec --loop

Se a API também precisa dos pacotes ao vivo, use duas portas:
  - Jogo → 20777 (capture)
  - capture --forward 127.0.0.1:20778
  - API TELEMETRY_UDP_PORT=20778
`);
}

function startCapture(options: CaptureOptions): void {
  const writer = new ArecWriter(
    options.outputFilePath,
    options.listenPort,
    options.name,
    options.note,
  );

  const socket = dgram.createSocket("udp4");
  const forwardSocket =
    options.forwardHost && options.forwardPort
      ? dgram.createSocket("udp4")
      : null;
  let startTime: number | null = null;
  let shuttingDown = false;

  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;

    const meta = writer.close();
    socket.close();
    forwardSocket?.close();

    const secs = (meta.durationMs / 1000).toFixed(1);
    console.log("\nGravação encerrada.");
    console.log(`  arquivo : ${options.outputFilePath}`);
    console.log(`  pacotes : ${meta.packetCount}`);
    console.log(`  duração : ${secs}s`);
    console.log(`  nome    : ${meta.name}`);
    process.exit(0);
  };

  socket.on("message", (msg: Buffer) => {
    const now = Date.now();
    if (startTime === null) {
      startTime = now;
      console.log("Primeiro pacote recebido — gravação iniciada.");
    }

    writer.write({
      timestamp: now - startTime,
      payload: msg,
    });

    if (forwardSocket && options.forwardHost && options.forwardPort) {
      forwardSocket.send(msg, options.forwardPort, options.forwardHost);
    }

    if (writer.count % 500 === 0) {
      const elapsed = ((now - startTime) / 1000).toFixed(1);
      console.log(`${writer.count} pacotes · ${elapsed}s`);
    }
  });

  socket.on("error", (err) => {
    console.error("Erro no socket UDP:", err.message);
    shutdown();
  });

  socket.bind(options.listenPort, options.host, () => {
    console.log(`Ouvindo UDP em ${options.host}:${options.listenPort}`);
    console.log(`Salvando em: ${options.outputFilePath}`);
    console.log(`Sessão: ${options.name}`);
    if (options.note) console.log(`Nota: ${options.note}`);
    if (options.forwardHost && options.forwardPort) {
      console.log(
        `Forward: ${options.forwardHost}:${options.forwardPort}`,
      );
    }
    console.log("");
    console.log("Configure o F1 → Telemetry Settings:");
    console.log(
      "  UDP enabled = on | Format = 2025 | Port = " + options.listenPort,
    );
    console.log(
      "  IP = IP desta máquina (no WSL2 use o IP da distro, não 127.0.0.1)",
    );
    console.log("");
    console.log(
      "Entre na corrida e pilote. Pressione Ctrl+C ao terminar as voltas.",
    );
  });

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

const argv = process.argv.slice(2);
if (argv.includes("--help") || argv.includes("-h")) {
  printHelp();
  process.exit(0);
}

startCapture(resolveOptions(argv));
