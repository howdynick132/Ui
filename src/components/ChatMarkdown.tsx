"use client";

import type { Components } from "react-markdown";
import { Children, isValidElement, useCallback, useMemo, useState, type ReactElement, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { KatexFence } from "@/components/KatexFence";
import { MermaidDiagram } from "@/components/MermaidDiagram";
import { copyTextToClipboard } from "@/lib/clipboard";
import { normalizeModelMarkdown } from "@/lib/model-markdown";
import { balanceStreamingMarkdownFences } from "@/lib/streaming-markdown";

/** hast/react-markdown may pass `className` as a string or string[]. */
function normalizeClassName(className: unknown): string {
  if (typeof className === "string") return className;
  if (Array.isArray(className)) return className.filter((c) => typeof c === "string").join(" ");
  return "";
}

function unwrapDiagramPre(children: ReactNode): ReactNode | null {
  const nodes = Children.toArray(children);
  if (nodes.length !== 1 || !isValidElement(nodes[0])) return null;
  const only = nodes[0] as ReactElement;
  if (only.type === MermaidDiagram || only.type === KatexFence) return only;
  return null;
}

function reactNodeToPlainText(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(reactNodeToPlainText).join("");
  if (isValidElement(node)) {
    const props = node.props as { children?: ReactNode };
    return reactNodeToPlainText(props.children);
  }
  return "";
}

function CopyCodeGlyph({ className }: { className?: string }) {
  return (
    <svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" />
    </svg>
  );
}

function CodeBlockChrome({ children }: { children: ReactNode }) {
  const plain = useMemo(() => reactNodeToPlainText(children), [children]);
  const [copied, setCopied] = useState(false);
  const onCopy = useCallback(() => {
    void copyTextToClipboard(plain)
      .then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      })
      .catch(() => {});
  }, [plain]);

  return (
    <div className="group/codebox relative my-3 overflow-hidden rounded-xl border border-[var(--sidebar-border)] bg-[var(--inset)]">
      <span
        className="pointer-events-none absolute left-2 top-1.5 z-10 flex h-8 min-w-[1.5rem] select-none items-center justify-center font-mono text-xs font-semibold leading-none code-block-lang sm:left-2.5 sm:min-w-[1.625rem] sm:text-[0.8125rem]"
        title="Code"
        aria-hidden
      >
        {'</>'}
      </span>
      <button
        type="button"
        onClick={onCopy}
        title={copied ? "Copied" : "Copy code"}
        aria-label={copied ? "Copied" : "Copy code"}
        className="absolute right-1.5 top-1.5 z-10 flex h-8 min-h-[2rem] shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-[var(--muted)] transition hover:bg-[var(--surface-hover)]/80 hover:text-[var(--foreground)] active:bg-[var(--surface-hover)] sm:right-2 sm:top-2 sm:h-8"
      >
        <CopyCodeGlyph className="shrink-0 opacity-80" />
        <span className="hidden sm:inline">{copied ? "Copied" : "Copy"}</span>
      </button>
      <pre className="m-0 overflow-x-auto px-3 pb-3 pt-9 font-mono text-xs leading-relaxed text-[var(--foreground)] sm:px-3 sm:pb-3 sm:pt-10">
        {children}
      </pre>
    </div>
  );
}

const markdownComponents: Components = {
  h1: ({ children }) => (
    <h1 className="mb-3 mt-6 border-b border-[var(--sidebar-border)] pb-2 text-xl font-bold text-[var(--foreground)] first:mt-0">
      {children}
    </h1>
  ),
  h2: ({ children }) => (
    <h2 className="mb-2 mt-5 text-lg font-semibold text-[var(--foreground)] first:mt-0">{children}</h2>
  ),
  h3: ({ children }) => (
    <h3 className="mb-2 mt-4 text-base font-semibold text-[var(--foreground)] first:mt-0">{children}</h3>
  ),
  h4: ({ children }) => (
    <h4 className="mb-2 mt-3 text-sm font-semibold text-[var(--foreground)] first:mt-0">{children}</h4>
  ),
  h5: ({ children }) => (
    <h5 className="mb-1.5 mt-3 text-sm font-medium text-[var(--foreground)] first:mt-0">{children}</h5>
  ),
  h6: ({ children }) => (
    <h6 className="mb-1.5 mt-3 text-xs font-semibold uppercase text-[var(--muted)] first:mt-0">
      {children}
    </h6>
  ),
  p: ({ children }) => <p className="mb-3 last:mb-0 leading-relaxed text-[var(--foreground)]">{children}</p>,
  strong: ({ children }) => <strong className="font-semibold text-[var(--foreground)]">{children}</strong>,
  em: ({ children }) => <em className="italic text-[var(--foreground)]">{children}</em>,
  del: ({ children }) => <del className="text-[var(--muted)] line-through">{children}</del>,
  blockquote: ({ children }) => (
    <blockquote className="my-3 border-l-4 border-[var(--sidebar-border)] pl-4 text-[var(--muted)] italic">
      {children}
    </blockquote>
  ),
  hr: () => <hr className="my-6 border-[var(--sidebar-border)]" />,
  ul: ({ children }) => (
    <ul className="mb-3 list-disc space-y-1 pl-6 text-[var(--foreground)] last:mb-0">{children}</ul>
  ),
  ol: ({ children }) => (
    <ol className="mb-3 list-decimal space-y-1 pl-6 text-[var(--foreground)] last:mb-0">{children}</ol>
  ),
  li: ({ children }) => <li className="leading-relaxed [&>input]:mr-2 [&>input]:align-middle">{children}</li>,
  input: ({ type, checked, ...props }) => {
    if (type === "checkbox") {
      return (
        <input
          type="checkbox"
          checked={Boolean(checked)}
          readOnly
          className="mr-2 align-middle accent-[var(--foreground)]"
          {...props}
        />
      );
    }
    return <input type={type} {...props} />;
  },
  a: ({ href, children }) => (
    <a
      href={href}
      className="text-[var(--accent-muted)] underline decoration-[var(--sidebar-border)] underline-offset-2 hover:text-[var(--foreground)]"
      target="_blank"
      rel="noopener noreferrer"
    >
      {children}
    </a>
  ),
  img: ({ src, alt }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src ?? ""} alt={alt ?? ""} className="my-3 max-h-96 max-w-full rounded-lg border border-[var(--sidebar-border)]" />
  ),
  table: ({ children }) => (
    <div className="my-4 w-full overflow-x-auto rounded-lg border border-[var(--sidebar-border)]">
      <table className="w-full min-w-[32rem] border-collapse text-left text-[var(--foreground)]">
        {children}
      </table>
    </div>
  ),
  thead: ({ children }) => <thead className="bg-[var(--surface)]">{children}</thead>,
  tbody: ({ children }) => <tbody className="divide-y divide-[var(--sidebar-border)]">{children}</tbody>,
  tr: ({ children }) => <tr>{children}</tr>,
  th: ({ children }) => (
    <th className="border-b border-[var(--sidebar-border)] px-3 py-2 text-xs font-semibold uppercase text-[var(--foreground)]">
      {children}
    </th>
  ),
  td: ({ children }) => <td className="px-3 py-2 align-top text-[var(--foreground)]">{children}</td>,
  pre: ({ children }) => {
    const unwrapped = unwrapDiagramPre(children);
    if (unwrapped) return unwrapped;
    return <CodeBlockChrome>{children}</CodeBlockChrome>;
  },
  code: ({ className, children, ...props }) => {
    const text = String(children);
    const cls = normalizeClassName(className);

    // KaTeX inline math ($...$) — keep compact so it flows with text (rehype-katex fills children).
    if (cls.includes("math-inline")) {
      return (
        <code
          className={`${cls} mx-0.5 inline rounded bg-transparent px-0.5 align-middle font-[inherit] text-[0.95em] leading-normal text-[var(--foreground)] [&_.katex]:text-[var(--foreground)]`}
          {...props}
        >
          {children}
        </code>
      );
    }

    if (cls.includes("language-mermaid")) {
      return <MermaidDiagram chart={text} />;
    }

    if (/\blanguage-latex\b/.test(cls) || /\blanguage-tex\b/.test(cls)) {
      return <KatexFence math={text} display />;
    }

    const hasLangClass = /\blanguage-/.test(cls);
    const isBlock = hasLangClass || text.includes("\n");
    if (isBlock) {
      return (
        <code className={`${className ?? ""} block bg-transparent p-0 text-inherit`} {...props}>
          {children}
        </code>
      );
    }
    return (
      <code
        className="rounded bg-[var(--surface-hover)] px-1.5 py-0.5 font-mono text-[0.9em] text-[var(--foreground)]"
        {...props}
      >
        {children}
      </code>
    );
  },
};

const remarkPlugins = [remarkGfm, remarkMath];
const rehypePlugins = [rehypeKatex];

export function ChatMarkdown({
  content,
  className = "",
  streaming = false,
}: {
  content: string;
  className?: string;
  /** When true, balance unclosed ``` fences so the UI does not wrap the whole stream in a code box. */
  streaming?: boolean;
}) {
  const source = normalizeModelMarkdown(
    streaming ? balanceStreamingMarkdownFences(content) : content
  );
  return (
    <div
      className={`chat-markdown chat-assistant-body ${className}`}
    >
      <ReactMarkdown remarkPlugins={remarkPlugins} rehypePlugins={rehypePlugins} components={markdownComponents}>
        {source}
      </ReactMarkdown>
    </div>
  );
}
