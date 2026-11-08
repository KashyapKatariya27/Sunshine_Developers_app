// Universal multipart upload helper
import { Platform } from "react-native";
// expo/fetch is required on native for file:// URIs with FormData
// @ts-ignore
import { fetch as expoFetch } from "expo/fetch";

type FileRef = { uri: string; name?: string; mimeType?: string };

export async function uploadForm(
  url: string,
  opts: { headers?: Record<string, string>; files: Record<string, FileRef>; fields?: Record<string, string> },
) {
  const form = new FormData();
  if (opts.fields) {
    for (const [k, v] of Object.entries(opts.fields)) form.append(k, v);
  }
  for (const [field, f] of Object.entries(opts.files)) {
    const name = f.name || "upload.jpg";
    const type = f.mimeType || "image/jpeg";
    if (Platform.OS === "web") {
      const blob = await (await fetch(f.uri)).blob();
      form.append(field, blob, name);
    } else {
      const res = await expoFetch(f.uri);
      const blob = await res.blob();
      form.append(field, blob as any, name);
    }
  }
  const headers: Record<string, string> = { ...(opts.headers || {}) };
  delete headers["Content-Type"];
  const response = await fetch(url, { method: "POST", body: form, headers });
  if (!response.ok) throw new Error(`Upload failed: ${response.status}`);
  return response.json();
}
