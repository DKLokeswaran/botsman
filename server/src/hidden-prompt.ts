import { createInterface } from "node:readline";
import { Writable } from "node:stream";

export type HiddenPrompt = {
  // Asks one question. The answer is undefined when the owner stops the command.
  ask(question: string): Promise<string | undefined>;
  close(): void;
};

// Takes over the terminal so nothing typed is shown until `close`, between questions included. Lines typed or pasted
// ahead answer the next questions. Ctrl-C stops, as does Ctrl-D on an empty line.
export function openHiddenPrompt(): HiddenPrompt {
  const hidden = new Writable({ write: (_chunk, _encoding, done) => done() });
  const terminal = createInterface({ input: process.stdin, output: hidden, terminal: true, historySize: 0 });
  const answers = terminal[Symbol.asyncIterator]();
  // Ctrl-Z does nothing, because suspending would hand the terminal, and the rest of the password, to the shell.
  terminal.on("SIGTSTP", () => {});
  // A signal from another process stops the command the way Ctrl-C does.
  process.once("SIGINT", () => terminal.close());
  process.once("SIGTERM", () => terminal.close());
  return {
    ask: async (question) => {
      process.stdout.write(question);
      const { value, done } = await answers.next();
      process.stdout.write("\n");
      return done ? undefined : value;
    },
    close: () => terminal.close(),
  };
}
