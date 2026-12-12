import { fadesIn, opensOutside } from "@botsman/client-core";
import { memo, useMemo } from "react";
import { Linking } from "react-native";
import { markdown } from "@botsman/tokens";
import { EnrichedMarkdownText, type MarkdownStyle } from "react-native-enriched-markdown";
import { fontFamilies, radius, type Theme, useTheme } from "../theme";

// A reply's text drawn as Markdown in native text views, with tables, code blocks, and web or mail links that open in
// the browser or mail app. It redraws only when its text changes, so a streaming reply doesn't redraw the replies
// before it.
export const Markdown = memo(function Markdown({ text, streaming }: { text: string; streaming: boolean }) {
  const theme = useTheme();
  const style = useMemo(() => markdownStyle(theme), [theme]);
  return <EnrichedMarkdownText markdown={text} flavor="github" markdownStyle={style} streamingAnimation={fadesIn(text, streaming)} onLinkPress={openLink} />;
});

function openLink({ url }: { url: string }) {
  if (opensOutside(url)) void Linking.openURL(url).catch(() => undefined);
}

// The PC look from the shared Markdown sizes: a quote is a thin rule with muted text and no fill, inline code is mono on
// the muted background with no border, and tables and code blocks sit on the card colour with a border. Blocks are
// spaced by their bottom margin, which the library drops after the last block, like the PC's gap.
function markdownStyle({ colors }: Theme): MarkdownStyle {
  const block = { marginTop: 0, marginBottom: markdown.blockGap };
  const text = { fontFamily: fontFamilies.body, fontSize: markdown.textSize, lineHeight: Math.round(markdown.textSize * markdown.lineHeight), color: colors.foreground, ...block };
  const heading = (fontSize: number) => ({ ...block, fontFamily: fontFamilies.bodySemiBold, fontSize, lineHeight: Math.round(fontSize * markdown.headingLineHeight), color: colors.foreground });
  return {
    paragraph: text,
    h1: heading(markdown.headingSizes.h1),
    h2: heading(markdown.headingSizes.h2),
    h3: heading(markdown.headingSizes.h3),
    h4: heading(markdown.headingSizes.h4),
    list: { ...text, marginLeft: markdown.listIndent, bulletColor: colors.mutedForeground, markerColor: colors.mutedForeground },
    blockquote: { ...text, color: colors.mutedForeground, borderColor: colors.border, borderWidth: markdown.quoteBar, gapWidth: markdown.quoteGap, backgroundColor: "transparent", padding: 0, borderRadius: 0 },
    strong: { fontFamily: fontFamilies.bodySemiBold, color: colors.foreground },
    em: { fontStyle: "italic", color: colors.foreground },
    strikethrough: { color: colors.mutedForeground },
    link: { color: colors.primary, underline: true },
    code: { fontFamily: fontFamilies.mono, fontSize: markdown.codeSize, color: colors.foreground, backgroundColor: colors.muted, borderColor: "transparent" },
    codeBlock: { ...block, fontFamily: fontFamilies.mono, fontSize: markdown.codeSize, color: colors.foreground, backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, padding: markdown.codeBlockPadding },
    table: { ...text, headerFontFamily: fontFamilies.bodySemiBold, headerBackgroundColor: colors.card, headerTextColor: colors.foreground, rowEvenBackgroundColor: "transparent", rowOddBackgroundColor: "transparent", borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, cellPaddingHorizontal: markdown.cellPadding.horizontal, cellPaddingVertical: markdown.cellPadding.vertical },
    thematicBreak: { ...block, color: colors.border, height: 1 },
    taskList: { checkedColor: colors.primary, borderColor: colors.border, checkmarkColor: colors.primaryForeground, checkedTextColor: colors.mutedForeground },
  };
}
