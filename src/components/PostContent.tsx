import { useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

interface PostContentProps {
  content: string;
  /** The post is only words (no photo, video or poll): they get the room, as a larger serif. */
  standalone?: boolean;
}

/**
 * The size of a words-only post: a short thought reads like a pull quote, a longer one steps
 * down so it stays easy to read, and a long one is plain body text.
 */
const standaloneSize = (text: string) => {
  const n = text.trim().length;
  const lines = text.split("\n").length;
  if (n <= 90 && lines <= 3) return "text-[23px] leading-[1.3] tracking-[-0.01em]";
  if (n <= 220 && lines <= 5) return "text-[19px] leading-[1.42]";
  return "text-[17px] leading-[1.5]";
};

const PostContent = ({ content, standalone = false }: PostContentProps) => {
  const textRef = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  // Only offer "See more" when the text really is cut off.
  useLayoutEffect(() => {
    const el = textRef.current;
    if (el && !expanded) setOverflowing(el.scrollHeight > el.clientHeight + 2);
  }, [content, expanded]);

  // Parse content and render hashtags and mentions as clickable links
  const parseContent = (text: string) => {
    // Regex patterns for hashtags and mentions
    const hashtagPattern = /#(\w+)/g;
    const mentionPattern = /@(\w+)/g;
    
    const parts: (string | JSX.Element)[] = [];
    let lastIndex = 0;
    
    // Combined pattern to find links, hashtags and mentions (a link is matched whole, so a
    // "#" inside it isn't taken for a hashtag)
    // A saved mention, @[Name](id), comes first so its name isn't read as a plain @word.
    const combinedPattern = /(@\[[^\]\n]{1,80}\]\([0-9a-fA-F-]{36}\)|https?:\/\/[^\s<>"]+|#\w+|@\w+)/gi;
    let match;
    
    while ((match = combinedPattern.exec(text)) !== null) {
      // Add text before the match
      if (match.index > lastIndex) {
        parts.push(text.slice(lastIndex, match.index));
      }
      
      const matchedText = match[0];
      const key = `${match.index}-${matchedText}`;
      
      const rich = /^@\[([^\]\n]{1,80})\]\(([0-9a-fA-F-]{36})\)$/.exec(matchedText);
      if (rich) {
        // A person you picked from the suggestions: their name, linking to their profile.
        parts.push(
          <Link
            key={key}
            to={`/profile/${rich[2]}`}
            className="font-semibold text-primary hover:underline"
            onClick={(e) => e.stopPropagation()}
          >
            {rich[1]}
          </Link>
        );
      } else if (/^https?:\/\//i.test(matchedText)) {
        // Link: opens in a new tab; punctuation right after it stays as text
        const url = matchedText.replace(/[.,!?;:)\]}'"]+$/, "");
        parts.push(
          <a
            key={key}
            href={url}
            target="_blank"
            rel="noopener noreferrer nofollow ugc"
            className="text-primary hover:underline break-all"
            onClick={(e) => e.stopPropagation()}
          >
            {url}
          </a>
        );
        if (url.length < matchedText.length) parts.push(matchedText.slice(url.length));
      } else if (matchedText.startsWith('#')) {
        // Hashtag
        parts.push(
          <Link
            key={key}
            to={`/explore?q=${encodeURIComponent(matchedText)}`}
            className="text-primary hover:underline font-medium"
            onClick={(e) => e.stopPropagation()}
          >
            {matchedText}
          </Link>
        );
      } else if (matchedText.startsWith('@')) {
        // Mention
        const username = matchedText.slice(1);
        parts.push(
          <Link
            key={key}
            to={`/explore?q=${encodeURIComponent(username)}`}
            className="text-primary hover:underline font-medium"
            onClick={(e) => e.stopPropagation()}
          >
            {matchedText}
          </Link>
        );
      }
      
      lastIndex = match.index + matchedText.length;
    }
    
    // Add remaining text
    if (lastIndex < text.length) {
      parts.push(text.slice(lastIndex));
    }
    
    return parts.length > 0 ? parts : text;
  };

  return (
    <div className={standalone ? "mt-3 mb-1.5" : "mt-2.5"}>
      <p
        ref={textRef}
        className={`font-serif whitespace-pre-wrap break-words text-pretty ${standalone ? standaloneSize(content) : "text-[17px] leading-[1.5]"}`}
        // Long posts start folded at 6 lines, as on Facebook.
        style={expanded ? undefined : { display: "-webkit-box", WebkitLineClamp: 6, WebkitBoxOrient: "vertical", overflow: "hidden" }}
      >
        {parseContent(content)}
      </p>
      {(overflowing || expanded) && (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); setExpanded((x) => !x); }}
          className="mt-0.5 text-[15px] font-semibold text-muted-foreground hover:underline sm:text-base"
        >
          {expanded ? "See less" : "See more"}
        </button>
      )}
    </div>
  );
};

export default PostContent;
