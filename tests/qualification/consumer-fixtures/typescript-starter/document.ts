// Portable behavior: no Get Modular, filesystem or executor dependency.
export type Document = { readonly title: string; readonly body: string };
export type Formatter = { readonly render: (document: Document) => string };

function checkedTitle(document: Document): string {
  const title = document.title.trim();
  if (!title) throw new Error("A document title is required");
  return title;
}

export const plain: Formatter = {
  render: (document) => `${checkedTitle(document)}\n${document.body}\n`,
};
export const markdown: Formatter = {
  render: (document) => `# ${checkedTitle(document)}\n\n${document.body}\n`,
};
