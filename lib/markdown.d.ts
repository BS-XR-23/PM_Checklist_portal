// Markdown files are imported as text (next.config.mjs, webpack).
declare module "*.md" {
  const text: string;
  export default text;
}
