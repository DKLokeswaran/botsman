// The Zoetrik look as data. `pc-ui` reads it as CSS variables, and the Android app reads the objects directly.
import { type Palette, palettes } from "./palettes.ts";

export const fonts = {
  display: "Orbitron",
  body: "Inter",
  mono: "Fragment Mono",
} as const;

// Every font file the apps ship, from the fonts folder. Android knows each font by its file name.
export const fontFaces = {
  displayRegular: { family: fonts.display, weight: 400, file: "Orbitron_400Regular" },
  display: { family: fonts.display, weight: 700, file: "Orbitron_700Bold" },
  displayBlack: { family: fonts.display, weight: 900, file: "Orbitron_900Black" },
  body: { family: fonts.body, weight: 400, file: "Inter_400Regular" },
  bodyMedium: { family: fonts.body, weight: 500, file: "Inter_500Medium" },
  bodySemiBold: { family: fonts.body, weight: 600, file: "Inter_600SemiBold" },
  mono: { family: fonts.mono, weight: 400, file: "FragmentMono_400Regular" },
} as const;

type FontFace = (typeof fontFaces)[keyof typeof fontFaces];

// Where each font file is, from the tokens package's folder.
const fontPath = (face: FontFace) => `fonts/${face.file}.ttf`;

// Every font file's path, from the tokens package's folder, for builds that embed the files.
export const fontFiles = Object.values(fontFaces).map(fontPath);

export const radius = { md: 4, lg: 8 } as const;

// The 4-pixel spacing scale.
export const space = { 1: 4, 2: 8, 3: 12, 4: 16, 5: 24, 6: 32, 7: 64, 8: 128 } as const;

// Reading width of a chat column, in pixels.
export const readingWidth = 720;

// How replies draw Markdown, in pixels. Line heights are multiples of the text size.
export const markdown = {
  textSize: 16,
  lineHeight: 1.6,
  blockGap: 12,
  headingSizes: { h1: 22, h2: 16, h3: 14, h4: 14 },
  headingLineHeight: 1.4,
  codeSize: 13,
  codeBlockPadding: 12,
  listIndent: 24,
  quoteBar: 2,
  quoteGap: 12,
  cellPadding: { vertical: 6, horizontal: 10 },
} as const;

// The Markdown sizes as CSS variable lines, such as `--markdown-block-gap: 12px;`.
function markdownCss(): string[] {
  const px = (value: number) => `${value}px`;
  const values: Record<string, string> = {
    "text-size": px(markdown.textSize),
    "line-height": String(markdown.lineHeight),
    "block-gap": px(markdown.blockGap),
    "h1-size": px(markdown.headingSizes.h1),
    "h2-size": px(markdown.headingSizes.h2),
    "h3-size": px(markdown.headingSizes.h3),
    "h4-size": px(markdown.headingSizes.h4),
    "heading-line-height": String(markdown.headingLineHeight),
    "code-size": px(markdown.codeSize),
    "code-block-padding": px(markdown.codeBlockPadding),
    "list-indent": px(markdown.listIndent),
    "quote-bar": px(markdown.quoteBar),
    "quote-gap": px(markdown.quoteGap),
    "cell-padding-y": px(markdown.cellPadding.vertical),
    "cell-padding-x": px(markdown.cellPadding.horizontal),
  };
  return Object.entries(values).map(([name, value]) => `  --markdown-${name}: ${value};`);
}

// The CSS variable name for a palette key, such as `--card-foreground`.
export function cssVariable(key: keyof Palette): string {
  return `--${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
}

// The CSS rule that loads one font file. It covers every character in the file.
function fontFaceCss(face: FontFace): string {
  const lines = [
    `  font-family: "${face.family}";`,
    "  font-style: normal;",
    `  font-weight: ${face.weight};`,
    "  font-display: swap;",
    `  src: url("./${fontPath(face)}") format("truetype");`,
  ];
  return `@font-face {\n${lines.join("\n")}\n}\n`;
}

// The stylesheet `pc-ui` loads: the font files, then dark on `:root`, light under `[data-theme="light"]`.
export function themeCss(): string {
  const block = (selector: string, palette: Palette, extra: string[] = []) => {
    const lines = (Object.keys(palette) as (keyof Palette)[]).map((key) => `  ${cssVariable(key)}: ${palette[key]};`);
    return `${selector} {\n${[...lines, ...extra].join("\n")}\n}\n`;
  };
  const shared = [
    `  --radius: ${radius.md}px;`,
    `  --radius-large: ${radius.lg}px;`,
    `  --font-display: "${fonts.display}", sans-serif;`,
    `  --font-body: "${fonts.body}", system-ui, sans-serif;`,
    `  --font-mono: "${fonts.mono}", ui-monospace, monospace;`,
    `  --reading-width: ${readingWidth}px;`,
    ...markdownCss(),
  ];
  const faces = Object.values(fontFaces).map(fontFaceCss).join("\n");
  return `/* Generated from src/index.ts by scripts/write-theme-css.ts. */\n${faces}\n${block(":root", palettes.dark, shared)}\n${block('[data-theme="light"]', palettes.light)}`;
}
export * from "./marks.ts";
export * from "./app-icon.ts";
export * from "./palettes.ts";
