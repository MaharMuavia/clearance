/**
 * Hands the person a file made in the page. Nothing is fetched and nothing leaves the
 * browser: the text becomes a Blob and a temporary link to it is followed. The Custom UI
 * frame allows downloads that start from a click, so call this from a click handler.
 */
export function saveFile(name: string, mime: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
