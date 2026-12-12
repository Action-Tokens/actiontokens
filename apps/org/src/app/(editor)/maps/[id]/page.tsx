import EditorPage from "~/features/map-editor/editor-page";

export const metadata = { title: "Map editor" };

export default async function MapEditorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EditorPage mapId={id} />;
}
