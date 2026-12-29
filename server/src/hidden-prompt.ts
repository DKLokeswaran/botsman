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
  // A signal from another process, or a closed terminal, stops the way Ctrl-C does and gives the terminal back. The short
  // wait first takes in a password that was just pasted, which would otherwise show and go to the shell.
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP", "SIGQUIT"]) process.once(signal, () => setTimeout(() => terminal.close(), 50));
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
