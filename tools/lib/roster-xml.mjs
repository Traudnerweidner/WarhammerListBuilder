function escapeXml(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function toXml(node, tag = "roster", indent = "") {
  const attributes = [];
  const inner = [];
  for (const [key, value] of Object.entries(node)) {
    if (Array.isArray(value)) {
      const child = key.endsWith("ies") ? key.slice(0, -3) + "y" : key.slice(0, -1);
      inner.push(value.length ? `${indent}  <${key}>\n${value.map((item) => toXml(item, child, indent + "    ")).join("\n")}\n${indent}  </${key}>` : `${indent}  <${key}/>`);
    } else if (value && typeof value === "object") {
      inner.push(toXml(value, key, indent + "  "));
    } else if (value !== null && value !== undefined) {
      attributes.push(` ${key}="${escapeXml(value)}"`);
    }
  }
  return inner.length ? `${indent}<${tag}${attributes.join("")}>\n${inner.join("\n")}\n${indent}</${tag}>` : `${indent}<${tag}${attributes.join("")}/>`;
}
