import { AlertCircle, CheckCircle2 } from "@/components/icons";
import { useToast } from "@/hooks/use-toast";
import { Toast, ToastClose, ToastDescription, ToastProvider, ToastTitle, ToastViewport } from "@/components/ui/toast";

export function Toaster() {
  const { toasts } = useToast();

  return (
    <ToastProvider>
      {toasts.map(function ({ id, title, description, action, variant, ...props }) {
        return (
          <Toast key={id} variant={variant} {...props}>
            {variant === "destructive" && <AlertCircle className="h-[18px] w-[18px] shrink-0 text-[hsl(8_80%_72%)]" aria-hidden="true" />}
            {variant === "success" && <CheckCircle2 className="h-[18px] w-[18px] shrink-0 text-[hsl(16_70%_72%)]" aria-hidden="true" />}
            <div className="min-w-0 flex-1">
              {title && <ToastTitle>{title}</ToastTitle>}
              {description && <ToastDescription>{description}</ToastDescription>}
            </div>
            {action}
            {/* An action is its own way out; without one, a small ✕ (or swipe down, or wait). */}
            {!action && <ToastClose />}
          </Toast>
        );
      })}
      <ToastViewport />
    </ToastProvider>
  );
}
