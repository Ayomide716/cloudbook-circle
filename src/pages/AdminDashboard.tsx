import { PageHeader, Chips } from "@/components/layout/PageHeader";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import Navigation from "@/components/Navigation";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { RowSkeleton } from "@/components/skeletons/parts";
import EmptyState from "@/components/EmptyState";
import PersonRow from "@/components/PersonRow";
import { useToast } from "@/hooks/use-toast";
import { Check, Eye, Trash2, X } from "@/components/icons";
import ConfirmDialog from "@/components/ConfirmDialog";
import MoveMediaCard from "@/components/MoveMediaCard";
import StorageStatusCard from "@/components/StorageStatusCard";
import UsageCard from "@/components/UsageCard";
import { features } from "@/lib/features";
import PushTestCard from "@/components/PushTestCard";
import { formatDistanceToNow } from "date-fns";
import { useEffectEvent } from "@/hooks/use-effect-event";
import { cn, friendlyError } from "@/lib/utils";

interface Report {
  id: string;
  reporter_id: string;
  reported_id: string;
  reported_type: string;
  reason: string;
  description: string | null;
  status: string;
  created_at: string;
}

interface UserProfile {
  id: string;
  full_name: string | null;
  avatar_url: string | null;
  is_verified: boolean;
  created_at: string | null;
}

const AdminDashboard = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [pendingDeletePost, setPendingDeletePost] = useState<Report | null>(null);
  const [reports, setReports] = useState<Report[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<"reports" | "people">("reports");
  const [stats, setStats] = useState({ totalUsers: 0, totalPosts: 0, newUsersToday: 0, activeToday: 0, postsToday: 0 });

  const checkAuth = useEffectEvent(async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) { navigate("/auth"); return; }
    setCurrentUserId(session.user.id);

    // Check admin role
    const { data: roleData } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", session.user.id)
      .eq("role", "admin")
      .maybeSingle();

    if (!roleData) {
      setIsAdmin(false);
      setLoading(false);
      return;
    }
    setIsAdmin(true);
    await Promise.all([fetchReports(), fetchUsers(), fetchStats()]);
    setLoading(false);
  });

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  const fetchReports = async () => {
    const { data } = await supabase
      .from("reports")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100);
    // Admins can read every report via the "Admins can view all reports" RLS policy.
    setReports((data as Report[]) || []);
  };

  const fetchUsers = async () => {
    const { data } = await supabase
      .from("profiles")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(50);
    setUsers((data as UserProfile[]) || []);
  };

  const fetchStats = async () => {
    // Today, from midnight on this phone's clock.
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const since = today.toISOString();
    const [usersRes, postsRes, newUsersRes, activeRes, postsTodayRes] = await Promise.all([
      supabase.from("profiles").select("id", { count: "exact", head: true }),
      supabase.from("posts").select("id", { count: "exact", head: true }),
      supabase.from("profiles").select("id", { count: "exact", head: true }).gte("created_at", since),
      supabase.from("profiles").select("id", { count: "exact", head: true }).gte("last_seen", since),
      supabase.from("posts").select("id", { count: "exact", head: true }).gte("created_at", since),
    ]);
    setStats({
      totalUsers: usersRes.count || 0,
      totalPosts: postsRes.count || 0,
      newUsersToday: newUsersRes.count || 0,
      activeToday: activeRes.count || 0,
      postsToday: postsTodayRes.count || 0,
    });
  };

  const setReportStatus = async (report: Report, status: "resolved" | "dismissed") => {
    const { error } = await supabase.from("reports").update({ status }).eq("id", report.id);
    if (error) {
      toast({ title: "Couldn't update the report", variant: "destructive" });
      return false;
    }
    setReports((prev) => prev.map((r) => (r.id === report.id ? { ...r, status } : r)));
    return true;
  };

  const handleDeletePost = async (report: Report) => {
    setPendingDeletePost(null);
    const { error } = await supabase.from("posts").delete().eq("id", report.reported_id);
    if (error) {
      toast({ title: "Cannot delete this post", description: friendlyError(error), variant: "destructive" });
      return;
    }
    await setReportStatus(report, "resolved");
    toast({ title: "Post removed and report resolved" });
  };

  /** Where the reported thing lives (the id is a post's, reel's or person's, depending on the type). */
  const reportedPath = (report: Report) =>
    report.reported_type === "post" ? `/post/${report.reported_id}`
    : report.reported_type === "reel" ? `/reels/${report.reported_id}`
    : report.reported_type === "profile" ? `/profile/${report.reported_id}`
    : null;

  const openReports = reports.filter((r) => r.status === "pending").length;
  const today = [
    { label: "New people", value: stats.newUsersToday, note: `${stats.totalUsers.toLocaleString()} in total` },
    { label: "Active", value: stats.activeToday, note: "Opened Ember" },
    { label: "Posts", value: stats.postsToday, note: `${stats.totalPosts.toLocaleString()} in total` },
    { label: "Open reports", value: openReports, note: `${reports.length} in total` },
  ];

  // The page's shape in grey while it loads, as on Settings.
  if (loading) return (
    <div className="min-h-screen bg-background">
      <Navigation currentUserId={currentUserId || undefined} />
      <div className="mx-auto max-w-[640px] space-y-6 px-4 pb-28 sm:py-6" aria-busy="true">
        <PageHeader back title="Admin" className="-mx-4 mb-3 sm:mx-0 sm:mb-6" />
        <div className="grid grid-cols-2 gap-2.5">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[92px] rounded-2xl" />)}
        </div>
        <div className="overflow-hidden rounded-2xl border bg-card">
          {[0, 1, 2].map((i) => <RowSkeleton key={i} avatar="h-9 w-9" lines={[50, 30]} />)}
        </div>
      </div>
    </div>
  );

  if (isAdmin === false) return (
    <div className="min-h-screen bg-background">
      <Navigation currentUserId={currentUserId || undefined} />
      <div className="mx-auto max-w-[640px] px-4 sm:py-6">
        <PageHeader back title="Admin" className="-mx-4 mb-3 sm:mx-0 sm:mb-6" />
        <EmptyState
          emoji="flag"
          title="This page is for admins"
          text="Your account doesn't have admin access, so there's nothing to see here."
          action={<Button className="rounded-full" onClick={() => navigate("/")}>Back to your feed</Button>}
        />
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-background">
      <Navigation currentUserId={currentUserId || undefined} />

      <div className="settings-stagger mx-auto max-w-[640px] px-4 pb-28 sm:py-6 md:pb-8">
        <PageHeader back title="Admin" className="-mx-4 mb-3 sm:mx-0 sm:mb-6" />

        {/* Today at a glance, totals underneath. */}
        <section className="mb-8">
          <SectionTitle title="Today" />
          <div className="grid grid-cols-2 gap-2.5">
            {today.map((s) => (
              <div key={s.label} className="rounded-2xl border border-border bg-card p-4 shadow-[0_1px_2px_rgb(0_0_0/0.04)]">
                <p className="text-[13px] font-medium text-muted-foreground">{s.label}</p>
                <p className="mt-1 font-display text-[30px] font-medium leading-none tabular-nums tracking-tight">{s.value.toLocaleString()}</p>
                <p className="mt-1.5 text-[12px] text-muted-foreground">{s.note}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mb-8">
          <SectionTitle title={view === "reports" ? "Reports" : "Newest people"} />
          <div className="mb-3">
            <Chips
              label="Show"
              value={view}
              onChange={setView}
              options={[
                { value: "reports", label: openReports ? `Reports · ${openReports}` : "Reports" },
                { value: "people", label: "People" },
              ]}
            />
          </div>

          {view === "reports" ? (
            reports.length === 0 ? (
              <div className="rounded-2xl border border-border bg-card">
                <EmptyState emoji="flag" title="No reports to review" text="When someone reports a post, reel or person, it shows up here." className="py-10" />
              </div>
            ) : (
              <div className="list-rise divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
                {reports.map((report) => (
                  <div key={report.id} className="flex items-start gap-3 p-4">
                    <div className="min-w-0 flex-1">
                      <div className="mb-1 flex flex-wrap items-center gap-1.5">
                        <span className={cn(
                          "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                          report.status === "pending" ? "bg-primary/10 text-primary" : "bg-secondary text-muted-foreground"
                        )}>
                          {STATUS_LABEL[report.status] ?? report.status}
                        </span>
                        <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
                          {TYPE_LABEL[report.reported_type] ?? report.reported_type}
                        </span>
                        <span className="text-[12px] text-muted-foreground">
                          {formatDistanceToNow(new Date(report.created_at), { addSuffix: true })}
                        </span>
                      </div>
                      <p className="text-[15px] font-medium">{report.reason}</p>
                      {report.description && <p className="mt-0.5 text-[14px] text-muted-foreground">{report.description}</p>}
                    </div>
                    <div className="flex shrink-0 gap-0.5">
                      {reportedPath(report) && (
                        <ReportAction label={`View reported ${report.reported_type}`} onClick={() => navigate(reportedPath(report)!)}><Eye /></ReportAction>
                      )}
                      {report.reported_type === "post" && report.status === "pending" && (
                        <ReportAction label="Delete reported post" danger onClick={() => setPendingDeletePost(report)}><Trash2 /></ReportAction>
                      )}
                      {report.status === "pending" && (
                        <>
                          <ReportAction label="Mark resolved" onClick={() => setReportStatus(report, "resolved")}><Check /></ReportAction>
                          <ReportAction label="Dismiss report" onClick={() => setReportStatus(report, "dismissed")}><X /></ReportAction>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : (
            <div className="list-rise divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card py-1">
              {users.map((user) => (
                <PersonRow
                  key={user.id}
                  id={user.id}
                  name={user.full_name}
                  avatarUrl={user.avatar_url}
                  verified={user.is_verified}
                  subtitle={user.created_at ? `Joined ${formatDistanceToNow(new Date(user.created_at), { addSuffix: true })}` : undefined}
                />
              ))}
            </div>
          )}
        </section>

        {/* Checks for storage, push and uploads. */}
        <section className="space-y-2.5">
          <SectionTitle title="Tools" desc="Checks for uploads, storage and notifications." />
          {features.usageAlerts && <UsageCard />}
          <StorageStatusCard />
          <PushTestCard />
          <MoveMediaCard />
        </section>

        <ConfirmDialog
          open={!!pendingDeletePost}
          onOpenChange={(open) => !open && setPendingDeletePost(null)}
          title="Delete the reported post?"
          description="The post is removed for everyone and the report is marked resolved."
          onConfirm={() => pendingDeletePost && handleDeletePost(pendingDeletePost)}
        />
      </div>
    </div>
  );
};

const STATUS_LABEL: Record<string, string> = { pending: "Open", resolved: "Resolved", dismissed: "Dismissed" };
const TYPE_LABEL: Record<string, string> = { post: "Post", reel: "Reel", profile: "Person", comment: "Comment", group: "Group" };

/** A settings-style group heading. */
const SectionTitle = ({ title, desc }: { title: string; desc?: string }) => (
  <div className="mb-2 px-1">
    <h2 className="font-display text-[20px] font-medium leading-tight">{title}</h2>
    {desc && <p className="mt-0.5 text-[13px] text-muted-foreground">{desc}</p>}
  </div>
);

/** A quiet round icon button on a report row. */
const ReportAction = ({ label, onClick, danger, children }: { label: string; onClick: () => void; danger?: boolean; children: React.ReactNode }) => (
  <button
    type="button"
    onClick={onClick}
    aria-label={label}
    title={label}
    className={cn(
      "press flex h-9 w-9 items-center justify-center rounded-full transition-colors [&_svg]:h-[18px] [&_svg]:w-[18px]",
      danger ? "text-destructive hover:bg-destructive/10" : "text-muted-foreground hover:bg-secondary hover:text-foreground"
    )}
  >
    {children}
  </button>
);

export default AdminDashboard;
