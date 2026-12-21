import { useCallback, useEffect, useState } from "react";
import axios from "axios";
import {
  fetchCandidateById,
  updateCandidateStatus as updateCandidateStatusRequest,
} from "../services/candidates";

function getErrorMessage(error) {
  return (
    error?.response?.data?.message || "Unable to load candidate information."
  );
}

export function useCandidateDetails(candidateId) {
  const [candidate, setCandidate] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [unauthorized, setUnauthorized] = useState(false);
  const [refreshVersion, setRefreshVersion] = useState(0);

  const loadCandidate = useCallback(
    async (signal) => {

      setError("");
      setNotFound(false);
      setUnauthorized(false);

      try {
        const result = await fetchCandidateById(candidateId, signal);
        setCandidate(result);
      } catch (requestError) {
        if (axios.isCancel(requestError)) {
          return;
        }

        const status = requestError?.response?.status;
        setNotFound(status === 404);
        setUnauthorized(status === 401);
        setError(getErrorMessage(requestError));
      } finally {
        if (!signal.aborted) {
          setLoading(false);
        }
      }
    },
    [candidateId],
  );
  const updateStatus = useCallback(
    async (currentStatus) => {
      try {
        const updatedCandidate = await updateCandidateStatusRequest(
          candidateId,
          currentStatus,
        );
        setCandidate((currentCandidate) =>
          currentCandidate?.id === candidateId
            ? updatedCandidate
            : currentCandidate,
        );
        return updatedCandidate;
      } catch (requestError) {
        if (requestError?.response?.status === 401) {
          setUnauthorized(true);
        }
        throw requestError;
      }
    },
    [candidateId],
  );

  useEffect(() => {
    const controller = new AbortController();
    loadCandidate(controller.signal);

    return () => controller.abort();
  }, [loadCandidate, refreshVersion]);

  return {
    candidate,
    loading,
    error,
    notFound,
    unauthorized,
    refresh: () => setRefreshVersion((version) => version + 1),
    updateStatus,
  };
}
