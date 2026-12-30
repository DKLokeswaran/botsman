import { closeSync, constants, openSync, readSync } from "node:fs";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";

export type HiddenPrompt = {
  ask(question: string): Promise<string>;
  close(): void;
};

// Takes over the terminal so nothing typed is shown until `close`, between questions included. Lines typed or pasted
// ahead answer the next questions. Ctrl-C calls `onStop` at any time, as does Ctrl-D on an empty line.
export function openHiddenPrompt(onStop: () => never): HiddenPrompt {
  const hidden = new Writable({ write: (_chunk, _encoding, done) => done() });
  const terminal = createInterface({ input: process.stdin, output: hidden, terminal: true, historySize: 0 });
  const answers = terminal[Symbol.asyncIterator]();
  terminal.once("close", onStop);
  // Ctrl-Z does nothing, because suspending would hand the terminal, and the rest of the password, to the shell.
  terminal.on("SIGTSTP", () => {});
  // A signal from another process, or a closed terminal, stops the way Ctrl-C does and gives the terminal back.
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP", "SIGQUIT"]) {
    process.on(signal, () => {
      discardUnread();
      terminal.close();
    });
  }
  return {
    ask: async (question) => {
      process.stdout.write(question);
      const { value } = await answers.next();
      process.stdout.write("\n");
      // There is always an answer here, because a closed terminal has already ended the command.
      return value!;
    },
    close: () => {
      terminal.off("close", onStop);
      terminal.close();
    },
  };
}

// Throws away what was typed or pasted and not yet read, which would otherwise show and go to the shell. It takes 50 ms, so
// the rest of a paste can arrive, and it blocks, so nothing else, such as saving the password, happens meanwhile.
function discardUnread(): void {
  const terminal = openSync("/dev/stdin", constants.O_RDONLY | constants.O_NONBLOCK);
  const unread = Buffer.alloc(4096);
  const pause = new Int32Array(new SharedArrayBuffer(4));
  const end = Date.now() + 50;
  while (Date.now() < end) {
    try {
      readSync(terminal, unread);
    } catch {
      // Nothing to read right now.
      Atomics.wait(pause, 0, 0, 5);
    }
  }
  closeSync(terminal);
}
