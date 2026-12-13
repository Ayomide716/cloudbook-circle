-- Update 21: calls.
--  - Call history: each one-to-one call is kept (who called, voice or video, answered or missed,
--    how long), so chats show "Missed voice call" and "Video call · 3:12", and there's a list of calls.
--  - A missed call sends an alert ("Missed voice call"), even when Ember is closed.
-- Run once in the Supabase SQL editor (the Cloudbook project). Safe to run more than once.

CREATE TABLE IF NOT EXISTS public.call_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  caller_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  callee_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  video boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'ringing' CHECK (status IN ('ringing', 'answered', 'missed', 'declined', 'busy')),
  started_at timestamptz NOT NULL DEFAULT now(),
  answered_at timestamptz,
  ended_at timestamptz,
  duration integer CHECK (duration IS NULL OR duration >= 0)
);
CREATE INDEX IF NOT EXISTS call_logs_caller_idx ON public.call_logs (caller_id, started_at DESC);
CREATE INDEX IF NOT EXISTS call_logs_callee_idx ON public.call_logs (callee_id, started_at DESC);
ALTER TABLE public.call_logs ENABLE ROW LEVEL SECURITY;

-- Both people in a call see it; the caller's phone writes it (it knows how the call went).
DROP POLICY IF EXISTS "Both people see their calls" ON public.call_logs;
CREATE POLICY "Both people see their calls" ON public.call_logs
  FOR SELECT USING (auth.uid() = caller_id OR auth.uid() = callee_id);
DROP POLICY IF EXISTS "Callers log their calls" ON public.call_logs;
CREATE POLICY "Callers log their calls" ON public.call_logs
  FOR INSERT WITH CHECK (auth.uid() = caller_id AND caller_id <> callee_id);
DROP POLICY IF EXISTS "Callers update their calls" ON public.call_logs;
CREATE POLICY "Callers update their calls" ON public.call_logs
  FOR UPDATE USING (auth.uid() = caller_id) WITH CHECK (auth.uid() = caller_id);
DROP POLICY IF EXISTS "Callers remove a call that never was" ON public.call_logs;
CREATE POLICY "Callers remove a call that never was" ON public.call_logs
  FOR DELETE USING (auth.uid() = caller_id);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'call_logs'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.call_logs;
  END IF;
END $$;

-- "Missed voice call" on the phone of the person who was called, once the call is marked missed.
CREATE OR REPLACE FUNCTION private.alert_missed_call()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  who TEXT;
BEGIN
  IF NEW.status = 'missed' AND OLD.status IS DISTINCT FROM 'missed' THEN
    -- Never through a block.
    IF EXISTS (
      SELECT 1 FROM blocks
      WHERE (blocker_id = NEW.callee_id AND blocked_id = NEW.caller_id) OR (blocker_id = NEW.caller_id AND blocked_id = NEW.callee_id)
    ) THEN
      RETURN NEW;
    END IF;
    SELECT coalesce(nullif(full_name, ''), 'Someone') INTO who FROM profiles WHERE id = NEW.caller_id;
    PERFORM private.queue_push(
      NEW.callee_id,
      'missed_call',
      coalesce(who, 'Someone'),
      CASE WHEN NEW.video THEN 'Missed video call' ELSE 'Missed voice call' END,
      '/messages?user=' || NEW.caller_id,
      'missed-' || NEW.id
    );
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS alert_missed_call ON public.call_logs;
CREATE TRIGGER alert_missed_call AFTER UPDATE OF status ON public.call_logs
  FOR EACH ROW EXECUTE FUNCTION private.alert_missed_call();

-- What's there now, to check: should list alert_missed_call and call_logs.
SELECT tgname AS name FROM pg_trigger WHERE tgname = 'alert_missed_call'
UNION ALL
SELECT relname FROM pg_class WHERE relname = 'call_logs' AND relkind = 'r'
ORDER BY 1;

NOTIFY pgrst, 'reload schema';
