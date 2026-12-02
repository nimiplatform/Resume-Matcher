/** Public Resume business vocabulary. No arbitrary URL, header, or Nimi method input. */
export const RESUME_INTEGRATION_ID = "io.github.nimiplatform.resume-matcher.workspace.v1";
export const CHUNK_BYTES = 128 * 1024;
export const MAX_FILE_BYTES = 100 * 1024 * 1024;
export const RESUME_ROUTES = [
  { name: "resume.workspace.identity", method: "GET", path: "/v1/workspace" },
  {
    name: "resume.improve_resume_preview_endpoint",
    method: "POST",
    path: "/v1/resumes/improve/preview",
  },
  {
    name: "resume.apply_keywords_endpoint",
    method: "POST",
    path: "/v1/resumes/improve/apply-keywords",
  },
  {
    name: "resume.improve_resume_confirm_endpoint",
    method: "POST",
    path: "/v1/resumes/improve/confirm",
  },
  { name: "resume.get_feature_config", method: "GET", path: "/v1/config/features" },
  { name: "resume.update_feature_config", method: "PUT", path: "/v1/config/features" },
  { name: "resume.get_language_config", method: "GET", path: "/v1/config/language" },
  { name: "resume.update_language_config", method: "PUT", path: "/v1/config/language" },
  { name: "resume.get_prompt_config", method: "GET", path: "/v1/config/prompts" },
  { name: "resume.update_prompt_config", method: "PUT", path: "/v1/config/prompts" },
  { name: "resume.get_feature_prompts", method: "GET", path: "/v1/config/feature-prompts" },
  { name: "resume.update_feature_prompts", method: "PUT", path: "/v1/config/feature-prompts" },
  { name: "resume.reset_database_endpoint", method: "POST", path: "/v1/config/reset" },
  { name: "resume.upload_resume", method: "POST", path: "/v1/resumes/upload" },
  { name: "resume.list_resumes", method: "GET", path: "/v1/resumes/list" },
  { name: "resume.improve_resume_endpoint", method: "POST", path: "/v1/resumes/improve" },
  { name: "resume.upload_job_descriptions", method: "POST", path: "/v1/jobs/upload" },
  { name: "resume.parse_job_metadata", method: "POST", path: "/v1/jobs/parse-metadata" },
  { name: "resume.add_to_queue", method: "POST", path: "/v1/jobs/queue" },
  { name: "resume.list_queue", method: "GET", path: "/v1/jobs/queue" },
  { name: "resume.clear_queue", method: "DELETE", path: "/v1/jobs/queue" },
  { name: "resume.generate_enhancements", method: "POST", path: "/v1/enrichment/enhance" },
  { name: "resume.regenerate_items", method: "POST", path: "/v1/enrichment/regenerate" },
  { name: "resume.bulk_update_applications", method: "PATCH", path: "/v1/applications/bulk" },
  { name: "resume.bulk_delete_applications", method: "POST", path: "/v1/applications/bulk-delete" },
  { name: "resume.resume_wizard_turn", method: "POST", path: "/v1/resume-wizard/turn" },
  { name: "resume.finalize_resume_wizard", method: "POST", path: "/v1/resume-wizard/finalize" },
  { name: "resume.parse_check_upload", method: "POST", path: "/v1/ats/parse-check" },
  { name: "resume.check_writing_endpoint", method: "POST", path: "/v1/writing/check" },
  { name: "resume.improve_writing_endpoint", method: "POST", path: "/v1/writing/improve" },
  { name: "resume.health_check", method: "GET", path: "/v1/health" },
  { name: "resume.get_status", method: "GET", path: "/v1/status" },
  { name: "resume.get_resume", method: "GET", path: "/v1/resumes" },
  { name: "resume.list_applications", method: "GET", path: "/v1/applications" },
  { name: "resume.create_application", method: "POST", path: "/v1/applications" },
  {
    name: "resume.improve_progress_stream",
    method: "GET",
    path: "/v1/resumes/improve/progress/{progress_id}",
  },
  {
    name: "resume.download_cover_letter_pdf",
    method: "GET",
    path: "/v1/resumes/{resume_id}/cover-letter/pdf",
  },
  { name: "resume.download_resume_pdf", method: "GET", path: "/v1/resumes/{resume_id}/pdf" },
  {
    name: "resume.retry_processing",
    method: "POST",
    path: "/v1/resumes/{resume_id}/retry-processing",
  },
  {
    name: "resume.update_cover_letter",
    method: "PATCH",
    path: "/v1/resumes/{resume_id}/cover-letter",
  },
  {
    name: "resume.update_outreach_message",
    method: "PATCH",
    path: "/v1/resumes/{resume_id}/outreach-message",
  },
  { name: "resume.update_title", method: "PATCH", path: "/v1/resumes/{resume_id}/title" },
  {
    name: "resume.update_template_settings",
    method: "PATCH",
    path: "/v1/resumes/{resume_id}/template-settings",
  },
  {
    name: "resume.set_default_master_resume",
    method: "POST",
    path: "/v1/resumes/{resume_id}/default",
  },
  { name: "resume.duplicate_resume", method: "POST", path: "/v1/resumes/{resume_id}/duplicate" },
  {
    name: "resume.generate_cover_letter_endpoint",
    method: "POST",
    path: "/v1/resumes/{resume_id}/generate-cover-letter",
  },
  {
    name: "resume.generate_outreach_endpoint",
    method: "POST",
    path: "/v1/resumes/{resume_id}/generate-outreach",
  },
  {
    name: "resume.generate_interview_prep_endpoint",
    method: "POST",
    path: "/v1/resumes/{resume_id}/generate-interview-prep",
  },
  {
    name: "resume.get_ats_score_for_resume",
    method: "GET",
    path: "/v1/resumes/{resume_id}/ats-score",
  },
  {
    name: "resume.recalculate_ats_score_for_resume",
    method: "POST",
    path: "/v1/resumes/{resume_id}/ats-score",
  },
  {
    name: "resume.get_job_description_for_resume",
    method: "GET",
    path: "/v1/resumes/{resume_id}/job-description",
  },
  { name: "resume.delete_queue_item", method: "DELETE", path: "/v1/jobs/queue/{item_id}" },
  { name: "resume.analyze_resume", method: "POST", path: "/v1/enrichment/analyze/{resume_id}" },
  { name: "resume.apply_enhancements", method: "POST", path: "/v1/enrichment/apply/{resume_id}" },
  {
    name: "resume.apply_regenerated_items",
    method: "POST",
    path: "/v1/enrichment/apply-regenerated/{resume_id}",
  },
  {
    name: "resume.draft_follow_up",
    method: "POST",
    path: "/v1/applications/{application_id}/follow-up",
  },
  {
    name: "resume.parse_check_resume",
    method: "POST",
    path: "/v1/resumes/{resume_id}/parse-check",
  },
  { name: "resume.update_resume_endpoint", method: "PATCH", path: "/v1/resumes/{resume_id}" },
  { name: "resume.delete_resume", method: "DELETE", path: "/v1/resumes/{resume_id}" },
  { name: "resume.get_job", method: "GET", path: "/v1/jobs/{job_id}" },
  {
    name: "resume.get_application_detail",
    method: "GET",
    path: "/v1/applications/{application_id}",
  },
  { name: "resume.update_application", method: "PATCH", path: "/v1/applications/{application_id}" },
  {
    name: "resume.delete_application",
    method: "DELETE",
    path: "/v1/applications/{application_id}",
  },
] as const;
export const TRANSFER_OPERATIONS = [
  "resume.upload.begin",
  "resume.upload.append",
  "resume.transfer.read",
  "resume.transfer.close",
] as const;
export type ResumeRequest = {
  params?: Record<string, string>;
  query?: Record<string, string>;
  body?: unknown;
  bodyUploadId?: string;
  form?: Array<{ name: string; value?: string; uploadId?: string; textUploadId?: string }>;
};
export function findResumeRoute(method: string, pathname: string) {
  for (const route of RESUME_ROUTES) {
    if (route.method !== method.toUpperCase()) continue;
    const names = [...route.path.matchAll(/\{(\w+)\}/g)].map((match) => match[1]);
    const match = new RegExp("^" + route.path.replace(/\{\w+\}/g, "([^/]+)") + "$").exec(pathname);
    if (match)
      return {
        route,
        params: Object.fromEntries(
          names.map((name, i) => [name, decodeURIComponent(match[i + 1])]),
        ),
      };
  }
  throw new Error("RESUME_OPERATION_UNAVAILABLE");
}
