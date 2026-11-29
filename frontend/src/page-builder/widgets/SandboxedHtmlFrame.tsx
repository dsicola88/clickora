import { createContext, useContext, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  HTML_FRAME_DOM_EVENT,
  HTML_SANDBOX_ALLOW,
  HTML_SANDBOX_FLAGS,
  TRUSTED_EMBED_SANDBOX,
  buildSandboxSrcDoc,
  parseFrameEventMessage,
  parseFrameHeightMessage,
  type SandboxFramePolicy,
  type TrustedEmbed,
} from "../sandboxedHtml";

export const HtmlSandboxPolicyContext = createContext<SandboxFramePolicy>({});

/** Embeds de vídeo/mapas confiáveis, responsivos, fora do sandbox opaco (ver `extractTrustedEmbeds`). */
export function TrustedEmbedFrames({ embeds, interactive = true }: { embeds: TrustedEmbed[]; interactive?: boolean }) {
  return (
    <>
      {embeds.map((e, i) => (
        <iframe
          key={`${i}-${e.src}`}
          src={e.src}
          title={e.title}
          allow={e.allow || undefined}
          allowFullScreen={e.allow.includes("fullscreen")}
          sandbox={TRUSTED_EMBED_SANDBOX}
          referrerPolicy="strict-origin-when-cross-origin"
          loading="lazy"
          data-presell-html-trusted-embed="1"
          style={{
            display: "block",
            width: "100%",
            maxWidth: e.maxWidth ? `${e.maxWidth}px` : undefined,
            aspectRatio: String(e.aspectRatio),
            height: "auto",
            border: 0,
            margin: "0 auto",
            pointerEvents: interactive ? undefined : "none",
          }}
        />
      ))}
    </>
  );
}

const INITIAL_HEIGHT = 150;

/**
 * HTML de widget num iframe sandbox de origem opaca. A altura acompanha o conteúdo via postMessage
 * (só aceite do próprio iframe). `interactive=false` no canvas do builder: o clique selecciona o widget.
 */
export function SandboxedHtmlFrame({
  code,
  frameId,
  title,
  interactive = true,
  style,
}: {
  code: string;
  frameId: string;
  title: string;
  interactive?: boolean;
  style?: CSSProperties;
}) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState<number | null>(null);
  const { blockTrackNavigation } = useContext(HtmlSandboxPolicyContext);
  const srcDoc = useMemo(
    () => buildSandboxSrcDoc(code, frameId, { blockTrackNavigation }),
    [code, frameId, blockTrackNavigation],
  );

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!ref.current || event.source !== ref.current.contentWindow) return;
      const next = parseFrameHeightMessage(event.data, frameId);
      if (next !== null) {
        setHeight(next);
        return;
      }
      const ev = parseFrameEventMessage(event.data, frameId);
      if (ev) window.dispatchEvent(new CustomEvent(HTML_FRAME_DOM_EVENT, { detail: ev }));
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [frameId]);

  return (
    <iframe
      ref={ref}
      title={title}
      sandbox={HTML_SANDBOX_FLAGS}
      allow={HTML_SANDBOX_ALLOW}
      referrerPolicy="strict-origin-when-cross-origin"
      srcDoc={srcDoc}
      data-presell-html-sandbox="1"
      style={{
        display: "block",
        width: "100%",
        border: 0,
        height: height ?? INITIAL_HEIGHT,
        pointerEvents: interactive ? undefined : "none",
        ...style,
      }}
    />
  );
}
