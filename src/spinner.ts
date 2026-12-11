const FRAMES = '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏';

/** Show a one-line spinner with `message` on stderr until `work` settles; nothing when stderr isn't a terminal. */
export async function spin<T>(message: string, work: Promise<T>): Promise<T> {
  const out = process.stderr;
  if (!out.isTTY) return work;
  let frame = 0;
  const draw = () => out.write(`\r${FRAMES[frame++ % FRAMES.length]} ${message}`);
  draw();
  const timer = setInterval(draw, 80);
  try {
    return await work;
  } finally {
    clearInterval(timer);
    out.write('\r\x1b[2K');
  }
}
