"use client";
import { X } from "lucide-react";
import { dropJob, retry, useJobs } from "@/lib/client/ingest";

export function Jobs({ openSettings }: { openSettings?: () => void }) {
  const jobs = useJobs();
  if (!jobs.length) return null;
  return (
    <div className="jobs" aria-live="polite">
      {jobs.map((job) => (
        <div key={job.id} className={job.state === "failed" ? "job" : "job busy"}>
          <b>{job.file.name}</b>
          <span className={job.state === "failed" ? "error" : "step"}>{job.state === "failed" ? job.error : job.state === "reading" ? "Reading" : "Waiting"}</span>
          {job.state === "failed" && <>
            {job.needsKey && openSettings ? <button className="btn" onClick={openSettings}>Settings</button> : job.canRetry && <button className="btn" onClick={() => retry(job.id)}>Retry</button>}
            <button className="icon" aria-label={`Remove ${job.file.name}`} onClick={() => dropJob(job.id)}><X size={18} /></button>
          </>}
        </div>
      ))}
    </div>
  );
}
