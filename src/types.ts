/** Pacote UDP capturado (timestamp relativo ao início da gravação). */
export interface RecordedPacket {
  /** ms desde o início da gravação */
  timestamp: number;
  /** payload bruto do UDP */
  payload: Buffer;
}

export interface RecordingMeta {
  /** Nome amigável (ex.: interlagos-5laps) */
  name: string;
  /** Nota livre (pista, voltas, setup) */
  note: string;
  createdAtMs: number;
  durationMs: number;
  packetCount: number;
  listenPort: number;
}

export interface CaptureOptions {
  listenPort: number;
  /** Caminho do arquivo .arec de saída */
  outputFilePath: string;
  name: string;
  note: string;
  host: string;
  /**
   * Se definido, espelha cada pacote para outro host:porta (ex.: API f1-udp).
   * Útil para gravar a corrida sem derrubar o engenheiro ao vivo.
   */
  forwardHost?: string;
  forwardPort?: number;
}

export interface ReplayOptions {
  filePath: string;
  targetHost: string;
  targetPort: number;
  loop: boolean;
  /** 1 = tempo real, 2 = 2x, 0.5 = metade */
  speed: number;
}
