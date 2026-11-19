// Como a mensagem aparece para a equipe: esconde as instruções internas que a Pérola recebe junto com áudios e fotos.
export function displayMessage(content: string, kind?: string | null): { text: string; label?: string } {
  if (content.startsWith("[Mensagem de VOZ")) { const i = content.indexOf("🎤"); return { label: "Áudio (transcrição automática)", text: i >= 0 ? content.slice(i + 2).trim() : "" }; }
  if (content.startsWith("[O cliente enviou um ÁUDIO que não foi possível ouvir")) return { label: "Áudio", text: "Não foi possível transcrever este áudio." };
  if (content.startsWith("[O cliente enviou uma FOTO")) { const c = /legenda "([^"]+)"/.exec(content)?.[1]; return { label: kind === "IMAGE" || content.includes("ANEXADA") ? "Foto" : "Foto (não foi possível abrir)", text: c ?? "" }; }
  if (content.startsWith("[O cliente enviou um PDF")) { const n = /PDF "([^"]+)"/.exec(content)?.[1]; const i = content.indexOf("📄"); return { label: `PDF${n ? ` · ${n}` : ""}${i >= 0 ? " (conteúdo lido automaticamente)" : " (não foi possível ler)"}`, text: i >= 0 ? content.slice(i + 2).trim() : "" }; }
  if (content.startsWith("[O cliente enviou ")) return { text: content.replace(/^\[|\]$/g, "") };
  return { text: content };
}
