import * as fs from "node:fs";
import * as path from "node:path";
import { asString, defaultArecPath, parseArgs } from "./cli";
import { isArecFile, iterateArec, readArecMeta } from "./format";

async function inspect(filePath: string): Promise<void> {
  const resolved = path.isAbsolute(filePath)
    ? filePath
    : path.resolve(process.cwd(), filePath);

  if (!fs.existsSync(resolved)) {
    throw new Error(`arquivo não encontrado: ${resolved}`);
  }

  const stat = fs.statSync(resolved);
  console.log(`Arquivo : ${resolved}`);
  console.log(`Tamanho : ${(stat.size / 1024).toFixed(1)} KiB`);

  if (!isArecFile(resolved)) {
    console.log("Formato : não-.arec (use .arec para metadados estruturados)");
    return;
  }

  const meta = readArecMeta(resolved);
  console.log(`Formato : AREC v1`);
  console.log(`Nome    : ${meta.name}`);
  console.log(`Nota    : ${meta.note || "(vazia)"}`);
  console.log(`Criado  : ${new Date(meta.createdAtMs).toISOString()}`);
  console.log(`Porta   : ${meta.listenPort}`);
  console.log(`Pacotes : ${meta.packetCount} (header)`);
  console.log(`Duração : ${(meta.durationMs / 1000).toFixed(2)}s (header)`);

  let counted = 0;
  let maxGap = 0;
  let prevTs = 0;
  let maxPayload = 0;
  let totalPayload = 0;

  for await (const { packet } of iterateArec(resolved)) {
    if (counted > 0) {
      maxGap = Math.max(maxGap, packet.timestamp - prevTs);
    }
    prevTs = packet.timestamp;
    maxPayload = Math.max(maxPayload, packet.payload.length);
    totalPayload += packet.payload.length;
    counted++;
  }

  console.log(`Pacotes : ${counted} (contagem real)`);
  console.log(`Gap máx : ${maxGap} ms entre pacotes`);
  console.log(`Payload : max ${maxPayload} B · média ${(totalPayload / Math.max(counted, 1)).toFixed(0)} B`);
}

const args = parseArgs(process.argv.slice(2));
if (process.argv.includes("--help") || process.argv.includes("-h")) {
  console.log(`
Uso: pnpm inspect -- --file recordings/interlagos-5laps.arec
`);
  process.exit(0);
}

const file = asString(args.file, defaultArecPath("interlagos-5laps"));
inspect(file).catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
