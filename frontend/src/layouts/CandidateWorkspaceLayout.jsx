import { useCallback, useEffect, useRef, useState } from "react";
import {
  Link,
  NavLink,
  Outlet,
  useLocation,
  useNavigate,
  useParams,
} from "react-router-dom";
import { AssessmentAudioSection } from "../components/candidates/AssessmentAudioSection";
import { useAuth } from "../hooks/useAuth";
import { useCandidateDetails } from "../hooks/useCandidateDetails";
import { useCandidateResumes } from "../hooks/useCandidateResumes";
import { useResumeProfile } from "../hooks/useResumeProfile";
import {
  CANDIDATE_STATUSES,
  CANDIDATE_STATUS_LABELS,
  CANDIDATE_STATUS_STYLES,
} from "../utils/candidates";

function OverviewIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-5 w-5"
      fill="none"
      stroke="currentColor"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
        d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"
      />
    </svg>
  );
}

function ResumeIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-5 w-5"
      fill="none"
      stroke="currentColor"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
        d="M7 3.75h7l4.25 4.5v12H7a2 2 0 0 1-2-2v-12a2.5 2.5 0 0 1 2-2.5Zm7 0v5h4.25M8.5 13h7m-7 3.5h7"
      />
    </svg>
  );
}

function ScreeningIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-5 w-5"
      fill="none"
      stroke="currentColor"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
        d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-5 4v-6.5A2.5 2.5 0 0 1 4 11V5.5Zm4 2h8m-8 4h5"
      />
    </svg>
  );
}

function AssessmentIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-5 w-5"
      fill="none"
      stroke="currentColor"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
        d="M8 4.5h8M9 3h6a1 1 0 0 1 1 1v2H8V4a1 1 0 0 1 1-1ZM6 5.5h-1v15h14v-15h-1M8.5 12l2.25 2.25L15.5 9.5"
      />
    </svg>
  );
}

function AudioIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-5 w-5"
      fill="none"
      stroke="currentColor"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
        d="M4 10v4m4-8v12m4-15v18m4-14v10m4-7v4"
      />
    </svg>
  );
}

function ActivityIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-5 w-5"
      fill="none"
      stroke="currentColor"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
        d="M4 19.5h16M5 16l4-4 3 2 6-7m0 0h-4m4 0v4"
      />
    </svg>
  );
}

const WORKSPACE_SECTIONS = [
  { path: "overview", label: "Overview", Icon: OverviewIcon },
  { path: "resume", label: "Resume", Icon: ResumeIcon },
  { path: "screening", label: "Screening", Icon: ScreeningIcon },
  { path: "assessment", label: "Assessment", Icon: AssessmentIcon },
  { path: "audio", label: "Audio & Transcript", Icon: AudioIcon },
  { path: "activity", label: "Activity", Icon: ActivityIcon },
];

function LoadingState() {
  return (
    <div className="flex min-h-[320px] items-center justify-center">
      <div className="text-center">
        <span className="mx-auto block h-8 w-8 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-700" />
        <p className="mt-3 text-sm text-slate-500">Loading candidate...</p>
      </div>
    </div>
  );
}

function CandidateLoadState({ title, message, action, children }) {
  return (
    <section className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
      <h2 className="text-lg font-semibold text-slate-950">{title}</h2>
      <p className="mt-2 text-sm leading-6 text-slate-600">{message}</p>
      {action || children}
    </section>
  );
}

function getStatusUpdateError(error) {
  return (
    error?.response?.data?.errors?.[0]?.message ||
    error?.response?.data?.message ||
    error?.message ||
    "Candidate status could not be updated. Try again."
  );
}

export function CandidateWorkspaceLayout() {
  const { candidateId } = useParams();
  const location = useLocation();
  const isAudioRoute = location.pathname.endsWith("/audio");
  const navigate = useNavigate();
  const { logout } = useAuth();
  const [assessmentSelection, setAssessmentSelection] = useState(null);
  const selectedAssessmentId =
    assessmentSelection?.candidateId === candidateId
      ? assessmentSelection.assessmentId
      : "";
  const setSelectedAssessmentId = useCallback(
    (assessmentId) => {
      setAssessmentSelection({ candidateId, assessmentId });
    },
    [candidateId],
  );
  const [audioSectionVisitedForCandidate, setAudioSectionVisitedForCandidate] =
    useState(() => (isAudioRoute ? candidateId : ""));
  const {
    candidate,
    loading,
    error,
    notFound,
    unauthorized,
    refresh,
    updateStatus: updateCandidateStatus,
  } = useCandidateDetails(candidateId);
  const {
    resumes,
    loading: resumesLoading,
    error: resumesError,
    unauthorized: resumesUnauthorized,
    refresh: refreshResumes,
  } = useCandidateResumes(candidateId);
  const latestResume = resumes[0];
  const {
    profile,
    loading: profileLoading,
    error: profileError,
    unavailable: profileUnavailable,
    unauthorized: profileUnauthorized,
    refresh: refreshProfile,
    mutationBusy: profileMutationBusy,
    mutationError: profileMutationError,
    mutationSuccess: profileMutationSuccess,
    parse: parseResume,
    saveReview: saveResumeReview,
    confirm: confirmResume,
  } = useResumeProfile(candidateId, latestResume?.id);

  async function handleResumeParse(reprocess = false) {
    const success = await parseResume(reprocess);

    if (success) {
      refresh();
    }

    return success;
  }

  const [statusSaving, setStatusSaving] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState(null);
  const [activityRefreshVersion, setActivityRefreshVersion] = useState(0);
  const statusRequestRef = useRef(false);
  const candidateStatusFeedback =
    statusFeedback?.candidateId === candidateId ? statusFeedback : null;

  const activeProfile =
    profile?.reviewStatus === "CONFIRMED" ||
    profile?.reviewStatus === "IN_REVIEW"
      ? profile.reviewedProfile
      : profile?.proposedProfile;

  useEffect(() => {
    if (!unauthorized && !resumesUnauthorized && !profileUnauthorized) {
      return;
    }

    logout();
    navigate("/login", { replace: true });
  }, [
    logout,
    navigate,
    profileUnauthorized,
    resumesUnauthorized,
    unauthorized,
  ]);

  const audioSectionVisited =
    isAudioRoute || audioSectionVisitedForCandidate === candidateId;

  if (loading) {
    return <LoadingState />;
  }

  if (notFound) {
    return (
      <CandidateLoadState
        title="Candidate not found"
        message="The candidate ID may be invalid or the candidate may no longer be available."
      >
        <Link
          to="/candidates"
          className="mt-5 inline-flex rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          Back to candidates
        </Link>
      </CandidateLoadState>
    );
  }

  if (error || !candidate) {
    return (
      <CandidateLoadState
        title="Candidate information could not be loaded"
        message={error || "The candidate record is unavailable."}
        action={
          <button
            type="button"
            onClick={refresh}
            className="mt-5 rounded-xl bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800"
          >
            Try again
          </button>
        }
      />
    );
  }

  const basePath = `/candidates/${candidateId}/workspace`;

  async function handleStatusChange(event) {
    const nextStatus = event.target.value;
    if (
      statusRequestRef.current ||
      statusSaving ||
      nextStatus === candidate.currentStatus
    ) {
      return;
    }

    statusRequestRef.current = true;
    setStatusSaving(true);
    setStatusFeedback(null);
    try {
      await updateCandidateStatus(nextStatus);
      setActivityRefreshVersion((version) => version + 1);
      setStatusFeedback({
        candidateId,
        type: "success",
        message: `Status updated to ${CANDIDATE_STATUS_LABELS[nextStatus]}.`,
      });
    } catch (requestError) {
      if (requestError?.response?.status !== 401) {
        setStatusFeedback({
          candidateId,
          type: "error",
          message: getStatusUpdateError(requestError),
        });
      }
    } finally {
      statusRequestRef.current = false;
      setStatusSaving(false);
    }
  }

  return (
    <div className="min-w-0">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <Link
              to="/candidates"
              className="text-sm font-semibold text-indigo-700 hover:text-indigo-900"
            >
              Back to Candidates
            </Link>
            <h2 className="mt-2 break-words text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">
              {candidate.fullName}
            </h2>
            {activeProfile?.currentRole?.title && (
              <p className="mt-1 break-words text-sm font-medium text-slate-700">
                {activeProfile.currentRole.title}
                {activeProfile.currentRole.company
                  ? ` · ${activeProfile.currentRole.company}`
                  : ""}
              </p>
            )}
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm text-slate-600">
              <span className="break-all">
                {candidate.email || "No email provided"}
              </span>
              <span className="break-all">
                {candidate.phone || "No phone provided"}
              </span>
            </div>
          </div>
          <div className="flex flex-col items-start gap-2 sm:items-end">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="relative inline-flex max-w-full">
                <select
                  aria-label="Candidate status"
                  value={candidate.currentStatus}
                  onChange={handleStatusChange}
                  disabled={statusSaving}
                  className={`max-w-full appearance-none rounded-full py-1 pl-2.5 pr-7 text-xs font-semibold ring-1 ring-inset outline-none transition focus:ring-2 focus:ring-indigo-300 disabled:cursor-wait disabled:opacity-70 ${
                    CANDIDATE_STATUS_STYLES[candidate.currentStatus] ||
                    "bg-slate-100 text-slate-700 ring-slate-200"
                  }`}
                >
                  {CANDIDATE_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {CANDIDATE_STATUS_LABELS[status]}
                    </option>
                  ))}
                </select>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 20 20"
                  fill="none"
                  className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
                >
                  <path
                    d="m5.5 7.5 4.5 4.5 4.5-4.5"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </span>
              {statusSaving && (
                <span role="status" className="text-xs text-slate-500">
                  Saving...
                </span>
              )}
            </div>
            {candidateStatusFeedback && (
              <p
                role={
                  candidateStatusFeedback.type === "error" ? "alert" : "status"
                }
                className={`text-sm ${
                  candidateStatusFeedback.type === "error"
                    ? "text-rose-700"
                    : "text-emerald-700"
                }`}
              >
                {candidateStatusFeedback.message}
              </p>
            )}
          </div>
        </div>
      </section>

      <div className="mt-5 min-w-0 rounded-xl border border-slate-200 bg-white shadow-sm">
        <nav
          aria-label="Candidate workspace sections"
          className="min-w-0 overflow-x-auto"
        >
          <div className="flex min-w-max gap-1 px-2">
            {WORKSPACE_SECTIONS.map(({ path, label, Icon }) => (
              <NavLink
                key={path}
                to={`${basePath}/${path}`}
                end
                onClick={() => {
                  if (path === "audio") {
                    setAudioSectionVisitedForCandidate(candidateId);
                  }
                }}
                className={({ isActive }) =>
                  `inline-flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-3 py-3 text-sm font-medium transition sm:px-4 ${
                    isActive
                      ? "border-indigo-700 text-indigo-700"
                      : "border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-950"
                  }`
                }
              >
                <Icon />
                <span>{label}</span>
              </NavLink>
            ))}
          </div>
        </nav>
      </div>

      <div className="mt-5 min-w-0">
        <Outlet
          key={candidateId}
          context={{
            candidate,
            resumes,
            latestResume,
            resumesLoading,
            resumesError,
            refreshResumes,
            profile,
            profileLoading,
            profileError,
            profileUnavailable,
            refreshProfile,
            profileMutationBusy,
            profileMutationError,
            profileMutationSuccess,
            parseResume: handleResumeParse,
            saveResumeReview,
            confirmResume,
            activeProfile,
            selectedAssessmentId,
            setSelectedAssessmentId,
            activityRefreshVersion,
          }}
        />
      </div>
      {audioSectionVisited && selectedAssessmentId && !isAudioRoute && (
        <p
          role="status"
          className="mt-3 rounded-xl border border-indigo-100 bg-indigo-50 px-4 py-3 text-sm text-indigo-800"
        >
          Audio &amp; Transcript remains open while you view this section. Any
          active recording is stopped and kept as a draft to review when you
          return.
        </p>
      )}
      {audioSectionVisited && selectedAssessmentId && (
        <div className={isAudioRoute ? "mt-5 min-w-0" : "hidden"}>
          <AssessmentAudioSection
            key={`${candidateId}-${selectedAssessmentId}`}
            candidateId={candidateId}
            assessmentId={selectedAssessmentId}
            isActive={isAudioRoute}
          />
        </div>
      )}
    </div>
  );
}
