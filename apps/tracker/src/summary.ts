/** Card previews drop Markdown syntax but keep line breaks, so list items stay apart. */
export function toPlainSummary(markdown: string): string {
  return markdown
    .replace(/^\s*(```|~~~).*$/gm, "")
    .replace(/!?\[\[(?:[^\]|]+\|)?([^\]|]+)\]\]/g, "$1")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*(?:#{1,6}|>|[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/gm, "")
    .replace(/(\*\*|__|~~|==|`)(.+?)\1/g, "$2")
    .replace(/(^|[^\w*])\*(?!\s)([^*\n]*[^*\s])\*(?!\w)/gm, "$1$2")
    .replace(/\n\s*\n/g, "\n")
    .trim();
}
