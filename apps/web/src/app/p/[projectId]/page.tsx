import { codeAccess, planForWorkspace } from "@truframe/billing";
import { BUILTIN_SKILLS } from "@truframe/skills";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProjectEditor } from "@/components/editor/project-editor";
import { getServerContext } from "@/lib/server/context";
import { previewOrigin } from "@/lib/server/preview";
import { isProjectId } from "@/lib/server/projects";
import { requireWorkspace } from "@/lib/server/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Editor · Truframe" };

export default async function EditorPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  if (!isProjectId(projectId)) notFound();
  const { repos, workspace } = await requireWorkspace();
  const project = await repos.projects.get(projectId);
  if (!project) notFound();
  const { env } = await getServerContext();
  const agentEnabled = Boolean(
    (env as unknown as { TRUFRAME_AGENT_URL?: string }).TRUFRAME_AGENT_URL,
  );
  const skills = BUILTIN_SKILLS.map((s) => ({
    id: s.id,
    name: s.name,
    description: s.description,
    source: "builtin" as const,
  }));
  return (
    <ProjectEditor
      projectId={project.id}
      projectName={project.name}
      previewOrigin={previewOrigin(await getServerContext())}
      codeAccess={codeAccess(planForWorkspace(workspace))}
      agentEnabled={agentEnabled}
      skills={skills}
    />
  );
}
