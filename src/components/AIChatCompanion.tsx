import { useState, useRef, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Send, Loader2, ArrowLeft, Sparkles } from "@/components/icons";
import { m as motion } from "framer-motion";
import { cn, friendlyError } from "@/lib/utils";
import ReactMarkdown from "react-markdown";
import { supabase } from "@/integrations/supabase/client";

interface Message {
  role: "user" | "assistant";
  content: string;
}

interface AIChatCompanionProps {
  onBack?: () => void;
  mood?: string | null;
}

const CHAT_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/ai-chat`;

const AIChatCompanion = ({ onBack, mood }: AIChatCompanionProps) => {
  const [messages, setMessages] = useState<Message[]>([
    { role: "assistant", content: "Hi, I'm Ember AI. I can help you write a post, plan your weekend, or think something through. What's on your mind?" }
  ]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const sendMessage = async (e?: React.FormEvent, text = input) => {
    e?.preventDefault();
    if (!text.trim() || isLoading) return;

    const userMsg: Message = { role: "user", content: text.trim() };
    const newMessages = [...messages, userMsg];
    setMessages(newMessages);
    setInput("");
    setIsLoading(true);

    let assistantSoFar = "";

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Please sign in to chat with Ember AI.");

      const resp = await fetch(CHAT_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ messages: newMessages, mood }),
      });

      if (!resp.ok || !resp.body) {
        const errData = await resp.json().catch(() => ({}));
        throw new Error(errData.error || "Failed to connect");
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let textBuffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        textBuffer += decoder.decode(value, { stream: true });

        let newlineIndex: number;
        while ((newlineIndex = textBuffer.indexOf("\n")) !== -1) {
          let line = textBuffer.slice(0, newlineIndex);
          textBuffer = textBuffer.slice(newlineIndex + 1);

          if (line.endsWith("\r")) line = line.slice(0, -1);
          if (line.startsWith(":") || line.trim() === "") continue;
          if (!line.startsWith("data: ")) continue;

          const jsonStr = line.slice(6).trim();
          if (jsonStr === "[DONE]") break;

          try {
            const parsed = JSON.parse(jsonStr);
            const content = parsed.choices?.[0]?.delta?.content as string | undefined;
            if (content) {
              assistantSoFar += content;
              setMessages(prev => {
                const last = prev[prev.length - 1];
                if (last?.role === "assistant" && prev.length === newMessages.length + 1) {
                  return prev.map((m, i) => i === prev.length - 1 ? { ...m, content: assistantSoFar } : m);
                }
                return [...prev, { role: "assistant", content: assistantSoFar }];
              });
            }
          } catch {
            textBuffer = line + "\n" + textBuffer;
            break;
          }
        }
      }
    } catch (err) {
      setMessages(prev => [...prev, { role: "assistant", content: friendlyError(err) || "I couldn't connect just now. Please try again." }]);
    } finally {
      setIsLoading(false);
    }
  };

  const empty = messages.length === 1;
  // A starter idea sends straight away, as if typed.
  const ask = (text: string) => void sendMessage(undefined, text);

  return (
    <div className="flex h-full flex-col overflow-hidden bg-background sm:rounded-2xl sm:border">
      {/* Header: the same bar as a chat with a person. */}
      <div className="flex flex-shrink-0 items-center gap-3 border-b px-2 pb-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] sm:px-3">
        {onBack && (
          <Button aria-label="Back" variant="ghost" size="icon" className="h-10 w-10 rounded-full" onClick={onBack}>
            <ArrowLeft className="h-5 w-5" />
          </Button>
        )}
        <AIMark className="h-10 w-10" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-display text-[19px] font-medium leading-tight">Ember AI</p>
          <p className="text-xs text-muted-foreground">{isLoading ? "Thinking…" : "Here to help, any time"}</p>
        </div>
      </div>

      {/* Messages */}
      <div className="flex-1 space-y-3 overflow-y-auto overscroll-contain px-3 py-4 sm:px-4">
        {messages.map((msg, i) => (
          <motion.div
            key={i}
            initial={{ opacity: 0, y: 8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.28, ease: [0.32, 0.72, 0, 1] }}
            className={cn("flex items-end gap-2", msg.role === "user" ? "justify-end" : "justify-start")}
          >
            {msg.role === "assistant" && <AIMark className="mb-0.5 h-7 w-7" small />}
            <div
              className={cn(
                "max-w-[80%] select-text rounded-[20px] px-3.5 py-2.5 text-[15px] leading-relaxed",
                msg.role === "user"
                  ? "rounded-br-md bg-chat-sent text-primary-foreground dark:text-white"
                  : "rounded-bl-md bg-chat-surface text-foreground",
              )}
            >
              {msg.role === "assistant" ? (
                <div className="prose prose-sm max-w-none text-[15px] text-foreground dark:prose-invert [&>p]:mb-0 [&>p:first-child]:mt-0 [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5 [&_li]:my-0.5 [&>*+*]:mt-2">
                  <ReactMarkdown>{msg.content}</ReactMarkdown>
                </div>
              ) : (
                <p>{msg.content}</p>
              )}
            </div>
          </motion.div>
        ))}
        {empty && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.15, duration: 0.35, ease: [0.32, 0.72, 0, 1] }}
            className="flex flex-wrap gap-2 pl-9 pt-1"
          >
            {SUGGESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => ask(q)}
                className="press rounded-full border bg-card px-3.5 py-2 text-left text-sm text-foreground/90 transition-colors hover:bg-accent"
              >
                {q}
              </button>
            ))}
          </motion.div>
        )}
        {isLoading && messages[messages.length - 1]?.role !== "assistant" && (
          <div className="flex items-end gap-2 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1">
            <AIMark className="mb-0.5 h-7 w-7" small />
            <div className="flex h-9 items-center gap-1 rounded-2xl rounded-bl-md bg-chat-surface px-3.5">
              {[0, 160, 320].map((d) => (
                <span key={d} className="h-2 w-2 rounded-full bg-muted-foreground motion-safe:animate-typing-dot" style={{ animationDelay: `${d}ms` }} />
              ))}
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Composer: the same pill as in chats. */}
      <form onSubmit={sendMessage} className="flex flex-shrink-0 items-end gap-2 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2">
        <Input
          placeholder="Ask anything"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={isLoading}
          enterKeyHint="send"
          className="h-11 flex-1 rounded-full border-0 bg-chat-surface px-4 text-[15px] focus-visible:ring-1 focus-visible:ring-offset-0"
        />
        <Button
          aria-label="Send"
          type="submit"
          size="icon"
          disabled={isLoading || !input.trim()}
          className="h-11 w-11 rounded-full bg-primary text-primary-foreground transition-transform hover:bg-primary/90 disabled:opacity-40"
        >
          {isLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}
        </Button>
      </form>
    </div>
  );
};

const SUGGESTIONS = ["Write a caption for my photo", "Plan a Saturday in Lagos", "Help me reply to a friend"];

/** Ember AI's picture: a clay circle with a spark, the same in the chat list and the chat. */
export const AIMark = ({ className, small }: { className?: string; small?: boolean }) => (
  <span className={cn("grid flex-shrink-0 place-items-center rounded-full bg-primary/10 text-primary", className)} aria-hidden="true">
    <Sparkles className={small ? "h-3.5 w-3.5" : "h-5 w-5"} fill="currentColor" />
  </span>
);

export default AIChatCompanion;
