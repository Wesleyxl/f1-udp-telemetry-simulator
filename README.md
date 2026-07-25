# Telemetry Simulator

Captura e replay de pacotes UDP do F1 para desenvolver o engenheiro **sem precisar do jogo aberto**.

Formato: `.arec` (binário) — payload UDP bit-a-bit igual ao do jogo.

## Pré-requisito da API

No `.env` da raiz:

```bash
TELEMETRY_ADAPTER=f1-udp
TELEMETRY_UDP_HOST=0.0.0.0
TELEMETRY_UDP_PORT=20777
```

Suba a API **antes** do replay (e **não** deixe o `capture` rodando — mesma porta):

```bash
# na raiz do monorepo
pnpm --filter @ai-race-engineer/api dev
```

## Start do simulador (replay)

Com a API no ar, em outro terminal:

```bash
pnpm replay -- --file recordings/interlagos-5laps.arec --loop --speed 1
```

Opções úteis:

| Flag | Efeito |
|------|--------|
| `--loop` | Repete a gravação (padrão: true) |
| `--loop false` | Toca uma vez e encerra |
| `--speed 2` | 2× mais rápido |
| `--port 20777` | Porta destino (padrão: 20777) |
| `--host 127.0.0.1` | Destino (padrão: localhost) |

Conferir se o sistema está recebendo:

```bash
curl http://127.0.0.1:3000/telemetry/status
curl http://127.0.0.1:3000/telemetry/latest
```

## Gravar uma nova sessão (com o jogo)

1. F1 → Telemetry Settings: UDP on, Format **2025**, Port **20777**, IP = IP do WSL (não `127.0.0.1`).
2. Capture:

```bash
pnpm capture -- --name interlagos-5laps --note "Interlagos · 5 voltas"
```

3. Complete a corrida → **Ctrl+C**.
4. Arquivo em `recordings/<name>.arec`.

Se a API também precisa dos pacotes **ao vivo** durante a gravação (duas portas):

```bash
pnpm capture -- --name interlagos-5laps --forward 127.0.0.1:20778
# API com TELEMETRY_UDP_PORT=20778
```

## Inspecionar gravação

```bash
pnpm inspect -- --file recordings/interlagos-5laps.arec
```

## Ajuda CLI

```bash
pnpm capture -- --help
pnpm replay -- --help
pnpm inspect -- --help
```
