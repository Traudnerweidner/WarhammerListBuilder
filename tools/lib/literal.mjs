const WIDTH = 140;
const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const RESERVED = new Set(("break case catch class const continue debugger default delete do else enum export extends false finally for function if " +
  "implements import in instanceof interface let new null package private protected public return static super switch this throw true try typeof " +
  "var void while with yield abstract boolean byte char double final float goto int long native short synchronized throws transient volatile").split(" "));

function escape(text) {
  return JSON.stringify(text).replace(/[\u007f-\uffff]/g, (char) => "\\u" + char.charCodeAt(0).toString(16).padStart(4, "0"));
}

function key(name) {
  return IDENTIFIER.test(name) && !RESERVED.has(name) ? name : escape(name);
}

function inline(value) {
  if (value === null || typeof value !== "object") return typeof value === "string" ? escape(value) : JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(inline).join(", ") + "]";
  const entries = Object.entries(value).filter(([, v]) => v !== undefined);
  return entries.length ? "{ " + entries.map(([k, v]) => key(k) + ": " + inline(v)).join(", ") + " }" : "{}";
}

function block(value, indent, prefix = 0) {
  const flat = inline(value);
  if (value === null || typeof value !== "object" || indent.length + prefix + flat.length <= WIDTH) return flat;
  const inner = indent + "  ";
  if (Array.isArray(value)) {
    if (!value.length) return "[]";
    return "[\n" + value.map((item) => inner + block(item, inner)).join(",\n") + "\n" + indent + "]";
  }
  const entries = Object.entries(value).filter(([, v]) => v !== undefined);
  if (!entries.length) return "{}";
  return "{\n" + entries.map(([k, v]) => inner + key(k) + ": " + block(v, inner, key(k).length + 2)).join(",\n") + "\n" + indent + "}";
}

export function formatLiteral(value, indent = "") {
  return block(value, indent);
}
