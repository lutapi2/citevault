import type { ChatMessage } from "./types";

export function formatConversationMarkdown(
  messages: ChatMessage[],
  workspaceName: string
): string {
  const header = [
    `# CiteVault — ${workspaceName || "Workspace"}`,
    "",
    `Exported: ${new Date().toISOString()}`,
    "",
    "---",
    "",
  ];

  const blocks = messages.map((msg, idx) => {
    const lines: string[] = [
      `## ${idx + 1}. ${msg.question}`,
      "",
      msg.error ? `> Error: ${msg.error}` : msg.answer || "_Sin respuesta_",
      "",
    ];

    if (msg.citations.length > 0) {
      lines.push("### Fuentes");
      lines.push("");
      for (const c of msg.citations) {
        const page = c.page_number !== null ? ` (p. ${c.page_number})` : "";
        lines.push(`- **[${c.index}] ${c.filename}**${page}: ${c.excerpt}`);
      }
      lines.push("");
    }

    return lines.join("\n");
  });

  return [...header, ...blocks].join("\n");
}
