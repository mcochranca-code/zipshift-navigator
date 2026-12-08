import { readFileSync } from "node:fs";
import ts from "typescript";

/**
 * Finds user-visible English copy in client TSX files (brief (c)8).
 *
 * - `untranslatedStrings` lists JSX text and visible attributes (aria-label,
 *   placeholder, title, alt, label) that are not inside a language branch
 *   (`language === "es" ? … : …`, `es ? … : …`) or an `{ en, es }` copy table.
 * - `englishCopy` collects the English side of every language branch and copy
 *   table, for the readability check.
 */
const VISIBLE_ATTRIBUTES = new Set(["aria-label", "placeholder", "title", "alt", "label", "tagline", "status"]);
const LANGUAGE_TEST = /\blanguage\b|\blang\b|(^|[^\w.])es\b|isEs/;
const COPY_TABLE_NAME = /translations|COPY|copy|_ES\b|LABELS/;

export type CopyHit = { line: number; text: string };

function source(file: string) {
  return ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}

function inLanguageBranch(node: ts.Node): boolean {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (ts.isConditionalExpression(parent) && LANGUAGE_TEST.test(parent.condition.getText())) return true;
    if (ts.isPropertyAssignment(parent) && /^(en|es)$/.test(parent.name.getText())) return true;
    if (ts.isVariableDeclaration(parent) && COPY_TABLE_NAME.test(parent.name.getText())) return true;
  }
  return false;
}

export function untranslatedStrings(file: string): CopyHit[] {
  const sf = source(file);
  const hits: CopyHit[] = [];
  const line = (node: ts.Node) => sf.getLineAndCharacterOfPosition(node.getStart()).line + 1;
  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node)) {
      const text = node.getText().replace(/\s+/g, " ").trim();
      if (/[A-Za-z]{3,}/.test(text) && !inLanguageBranch(node)) hits.push({ line: line(node), text });
    }
    if (ts.isJsxAttribute(node) && VISIBLE_ATTRIBUTES.has(node.name.getText()) && node.initializer && ts.isStringLiteral(node.initializer)) {
      if (/[A-Za-z]{3,}/.test(node.initializer.text)) hits.push({ line: line(node), text: node.initializer.text });
    }
    if (ts.isStringLiteral(node) && node.parent && (ts.isJsxExpression(node.parent) || ts.isConditionalExpression(node.parent)) && /[A-Za-z]{3,} [A-Za-z]/.test(node.text) && !inLanguageBranch(node)) {
      if (!/^[a-z0-9 :\-[\]#/.()]+$/.test(node.text) || /\s[A-Z]/.test(node.text)) hits.push({ line: line(node), text: node.text });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return hits;
}

function englishOfBranch(node: ts.ConditionalExpression): ts.Expression | null {
  const test = node.condition.getText();
  if (/===\s*"es"|^es$|isEs/.test(test.trim())) return node.whenFalse;
  if (/===\s*"en"/.test(test)) return node.whenTrue;
  return null;
}

function literalText(node: ts.Node): string | null {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isTemplateExpression(node)) return [node.head.text, ...node.templateSpans.map((span) => ` x ${span.literal.text}`)].join("");
  if (ts.isParenthesizedExpression(node)) return literalText(node.expression);
  return null;
}

/** English sentences shown to clients, from language branches and `en` copy tables. */
export function englishCopy(file: string): CopyHit[] {
  const sf = source(file);
  const hits: CopyHit[] = [];
  const add = (node: ts.Node, text: string | null) => {
    if (text && /[A-Za-z]{3,}\s+[A-Za-z]{2,}/.test(text)) hits.push({ line: sf.getLineAndCharacterOfPosition(node.getStart()).line + 1, text });
  };
  const visit = (node: ts.Node, inEnglishTable = false) => {
    if (ts.isConditionalExpression(node)) {
      const english = englishOfBranch(node);
      if (english) add(english, literalText(english));
    }
    if (ts.isPropertyAssignment(node) && node.name.getText() === "en" && ts.isObjectLiteralExpression(node.initializer)) {
      ts.forEachChild(node.initializer, (child) => visit(child, true));
      return;
    }
    if (inEnglishTable && ts.isPropertyAssignment(node)) {
      const text = literalText(node.initializer);
      if (text) add(node.initializer, text);
    }
    ts.forEachChild(node, (child) => visit(child, inEnglishTable));
  };
  visit(sf);
  return hits;
}
