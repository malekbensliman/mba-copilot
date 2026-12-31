'use client';

import {
  ChevronDown,
  ChevronRight,
  FileText,
  FolderUp,
  Menu,
  MessageSquarePlus,
  Send,
  Settings,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDropzone, type DropEvent } from 'react-dropzone';
import ReactMarkdown from 'react-markdown';
import DocumentTree from './components/DocumentTree';
import PasswordGate from './components/PasswordGate';
import SetupDiagnostics from './components/SetupDiagnostics';
import SettingsModal, { loadSettings } from './components/SettingsModal';
import type {
  ChatResponse,
  ChatSettings,
  DiagnosticsResult,
  Document,
  DocumentsResponse,
  ExtractResponse,
  Message,
  UploadResponse,
} from './types';
import { DEFAULT_SETTINGS } from './types';
import { summarizeUploads } from '@/lib/upload-summary';
import { describeUnreadVisuals } from '@/lib/unread-visuals';
import {
  DESELECTED_KEY,
  deselectedOf,
  restoreSelection,
  retrievalScope,
  scopeLabel,
} from '@/lib/selection';
import {
  applyMoves,
  FOLDERS_KEY,
  moveOutcome,
  type DocMove,
  type MoveOutcome,
} from '@/lib/tree-moves';
import {
  againIfReplyLost, embedOrDiscard,
  replaceIdsFor,
  uploadPath,
  withUploadedDocument,
} from '@/lib/uploads';

// Chunks embedded per /embed-batch request. A whole batch's text stays well
// under Vercel's 4.5MB body limit, and each request finishes well under the
// 60s function cap — so large documents index across many short calls.
const EMBED_BATCH_SIZE = 25;

/**
 * Embed and store an extracted document one batch at a time.
 *
 * Phase 2 of batched ingestion: the browser drives the loop so a large
 * document is indexed across many short backend calls instead of one request
 * that would exceed the serverless time limit.
 */
async function embedInBatches(
  extracted: ExtractResponse,
  displayName: string,
  setStatus: (status: string) => void,
): Promise<void> {
  const { document_id, filename, uploaded_at, total_chunks, chunks } = extracted;

  for (let i = 0; i < chunks.length; i += EMBED_BATCH_SIZE) {
    const batch = chunks.slice(i, i + EMBED_BATCH_SIZE);
    const done = Math.min(i + batch.length, total_chunks);
    setStatus(`Indexing ${displayName}... (${done}/${total_chunks} chunks) Do not refresh the page.`);

    const res = await fetch('/api/backend/embed-batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ document_id, filename, uploaded_at, total_chunks, chunks: batch }),
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.detail || errData.error || 'Indexing failed');
    }
  }
}

/** Delete a document whose upload failed partway (see embedOrDiscard); best effort. */
function discardDocument(id: string): Promise<Response> {
  return fetch(`/api/backend/documents/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/** A list of strings kept in this browser's localStorage, or [] when missing or invalid. */
function readStoredList(key: string): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string' && item.length > 0)
      : [];
  } catch {
    return [];
  }
}

/** Store a list of strings in localStorage; storage can be unavailable (private mode, quota). */
function writeStoredList(key: string, list: string[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    // The change still applies for this visit.
  }
}

export default function Home() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [documents, setDocuments] = useState<Document[]>([]);
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  // Empty folders kept in this browser: made with "New folder", or emptied by a move.
  const [folders, setFolders] = useState<string[]>([]);
  // Questions wait for the document list: until it loads, the ticks can't be honoured.
  const [documentsLoaded, setDocumentsLoaded] = useState(false);
  const [documentsError, setDocumentsError] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  // The tree change in progress ("Moving…", "Deleting…"). Uploads and tree changes never
  // overlap, or an upload could replace a document that's moving: each waits for the other.
  const [treeWork, setTreeWork] = useState<string | null>(null);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  // Why the last upload failed. Unlike `error`, it stays until dismissed: the fix it
  // describes (e.g. a Public Blob store) takes longer to read than a 5-second banner.
  const [uploadError, setUploadError] = useState<string | null>(null);
  // One line per uploaded file with pictures or charts that weren't read. Stays
  // until dismissed or the next upload, so the student can see what wasn't learned.
  const [unreadNotes, setUnreadNotes] = useState<string[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarWidth, setSidebarWidth] = useState(320); // Default 320px (was w-80 = 20rem = 320px)
  const [isResizing, setIsResizing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [diagnostics, setDiagnostics] = useState<DiagnosticsResult | null>(null);
  const [settings, setSettings] = useState<ChatSettings>(DEFAULT_SETTINGS);
  const [expandedSources, setExpandedSources] = useState<Set<number>>(new Set());
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  // The latest lists, for code that reads them after an await or from a callback made
  // once (processFiles), where the state it closes over can be out of date.
  const documentsRef = useRef<Document[]>([]);
  const foldersRef = useRef<string[]>([]);
  const treeWorkRef = useRef<string | null>(null);

  const tokenStats = useMemo(() => {
    // Token counting with model context limits
    const MODEL_CONTEXT_LIMITS: Record<string, number> = {
      'gpt-6-luna': 1050000,
    };

    try {
      // Use a simpler estimation: ~4 chars per token
      let totalTokens = 0;

      // Count tokens in system prompt
      totalTokens += Math.ceil(settings.system_prompt.length / 4);

      // Count tokens in messages
      messages.forEach((msg) => {
        totalTokens += Math.ceil(msg.content.length / 4) + 4;
        if (msg.sources) {
          msg.sources.forEach((source) => {
            totalTokens += Math.ceil((source.text || '').length / 4);
          });
        }
      });

      const contextLimit = MODEL_CONTEXT_LIMITS[settings.chat_model] || 128000;
      const percentage = Math.min(100, Math.round((totalTokens / contextLimit) * 100));

      return { totalTokens, contextLimit, percentage };
    } catch (err) {
      console.error('Token counting error:', err);
      return { totalTokens: 0, contextLimit: 128000, percentage: 0 };
    }
  }, [messages, settings.system_prompt, settings.chat_model]);

  const fetchDocuments = useCallback(async () => {
    try {
      const res = await fetch('/api/backend/documents');
      if (res.ok) {
        const data: DocumentsResponse = await res.json();
        const docs = data.documents || [];
        setDocuments(docs);
        // Tick every document except the ones the student unticked on an earlier visit.
        setSelectedDocIds(restoreSelection(docs.map((d) => d.id), readStoredList(DESELECTED_KEY)));
        setDocumentsLoaded(true);
        setDocumentsError(null);
        return;
      }
      console.error('Failed to fetch documents:', res.status);
    } catch (err) {
      console.error('Failed to fetch documents:', err);
    }
    setDocumentsError("Couldn't load your documents. Reload the page to try again.");
  }, []);

  // Load settings and the student's empty folders on mount
  useEffect(() => {
    // localStorage only exists in the browser, so it can't seed the initial
    // (server-rendered) state; syncing it in once after mount is intended.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSettings(loadSettings());
    foldersRef.current = readStoredList(FOLDERS_KEY);
    setFolders(foldersRef.current);
  }, []);

  useEffect(() => {
    documentsRef.current = documents;
  }, [documents]);

  // Fetch documents on mount
  useEffect(() => {
    // fetchDocuments only sets state after its fetch resolves (async).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchDocuments();
  }, [fetchDocuments]);

  // Run config diagnostics on mount (non-blocking; the banner only shows on failure)
  useEffect(() => {
    fetch('/api/backend/diagnostics')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: DiagnosticsResult | null) => {
        if (data) setDiagnostics(data);
      })
      .catch(() => {});
  }, []);

  // Scroll to bottom when messages change
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Clear error after 5 seconds
  useEffect(() => {
    if (error) {
      const timer = setTimeout(() => setError(null), 5000);
      return () => clearTimeout(timer);
    }
  }, [error]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || isLoading) return;
    // undefined searches every document, [] none, and null means the document list
    // hasn't loaded, so the ticks can't be honoured yet (see lib/selection.ts).
    const scope = retrievalScope(selectedDocIds, documents.map((d) => d.id), documentsLoaded);
    if (scope === null) return;

    const userMessage = input.trim();
    setInput('');
    setMessages((prev) => [...prev, { role: 'user', content: userMessage }]);
    setIsLoading(true);
    setError(null);

    try {
      const res = await fetch('/api/backend/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: userMessage,
          history: messages.map(({ role, content }) => ({ role, content })), // Only send role and content, not sources
          settings: settings,
          document_ids: scope,
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.detail || 'Failed to get response');
      }

      const data: ChatResponse = await res.json();
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: data.answer,
          sources: data.sources,
          weakMatches: data.weak_matches,
        },
      ]);
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'An error occurred';
      setError(errorMessage);
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: 'Sorry, I encountered an error. Please try again.',
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const processFiles = useCallback(async (files: File[]) => {
    if (files.length === 0) return;
    // Uploads are switched off while the tree changes, but a dropped folder is read
    // before this runs, and a tree change can start in that moment.
    if (treeWorkRef.current) {
      setError("A change to your documents is still running. Upload again once it's done.");
      return;
    }

    setIsUploading(true);
    setError(null);
    setUploadError(null);
    setUnreadNotes([]);
    const notes: string[] = [];

    const supportedExtensions = ['.pdf', '.docx', '.pptx', '.txt', '.md', '.csv'];
    const validFiles = files.filter((f) =>
      supportedExtensions.some((ext) => f.name.toLowerCase().endsWith(ext))
    );

    if (validFiles.length === 0) {
      setError('No supported files found. Please upload PDF, DOCX, PPTX, TXT, MD, or CSV files.');
      setIsUploading(false);
      return;
    }

    let successCount = 0;
    let failCount = 0;
    let firstFailure: { filename: string; message: string } | null = null;

    // Determine if we're uploading a folder (check first file for path info)
    const firstFile = validFiles[0] as File & { webkitRelativePath?: string; path?: string };
    const firstPath = firstFile.webkitRelativePath || firstFile.path || '';
    const isFolder = firstPath.includes('/');
    const folderName = isFolder ? firstPath.split('/')[0] : null;

    // Size threshold for using server-side upload proxy (4MB)
    const BLOB_UPLOAD_THRESHOLD = 4 * 1024 * 1024;
    for (const file of validFiles) {
      try {
        const fileWithPath = file as File & { webkitRelativePath?: string; path?: string };

        // Get the full path (webkitRelativePath from folder input, path from drag/drop)
        const fullPath = fileWithPath.webkitRelativePath || fileWithPath.path || '';

        // Display progress
        const displayName = folderName
          ? `${folderName} (${successCount + failCount + 1}/${validFiles.length})`
          : file.name;
        setUploadStatus(`Uploading ${displayName}... Do not refresh the page.`);

        // Prepare form data
        const formData = new FormData();
        formData.append('file', file);

        // The path the backend stores, cleaned like every path in the tree, so the list
        // shows what a reload will.
        const finalFilename = uploadPath(fullPath, file.name);
        if (finalFilename === null) {
          throw new Error("This file's name can't be used. Rename the file, then upload it again.");
        }

        console.log('Uploading file:', file.name, 'with path:', finalFilename, 'size:', file.size);

        let data: UploadResponse;
        let extracted: ExtractResponse;
        // The documents this upload replaces, which the backend deletes once the file is
        // read. Taken from the latest list right before each request (see replaceIdsFor).
        let replaceIds: string[] = [];

        // Choose upload method based on file size
        if (file.size > BLOB_UPLOAD_THRESHOLD) {
          // Large files: each chunk is uploaded as an individual blob via put()
          // (no 5MB minimum like S3 multipart), then the backend downloads all
          // parts in parallel, concatenates, and processes the assembled file.
          const CHUNK_SIZE = 3.5 * 1024 * 1024; // 3.5MB (within 4.5MB serverless limit)
          const totalChunks = Math.ceil(file.size / CHUNK_SIZE);
          console.log(`Using chunked upload for ${file.name} (${(file.size / 1024 / 1024).toFixed(2)} MB, ${totalChunks} chunks)`);

          // The parts are deleted once the file is read, so a second try sends them again.
          extracted = await againIfReplyLost(async () => {
            // Step 1: Upload each chunk as an individual blob
            const parts: Array<{ url: string; partNumber: number }> = [];
            for (let i = 0; i < totalChunks; i++) {
              const start = i * CHUNK_SIZE;
              const end = Math.min(start + CHUNK_SIZE, file.size);
              const chunk = file.slice(start, end);
              const partNumber = i + 1;

              setUploadStatus(`Uploading ${displayName}... (part ${partNumber}/${totalChunks}) Do not refresh the page.`);

              // Vercel sometimes kills the function right after the blob upload
              // succeeds but before it returns the part URL (the client sees a
              // 500 / no status). The blob is fine — retrying the part with
              // backoff almost always lands it, so don't fail the whole file.
              let partData: { url: string; partNumber: number } | undefined;
              const maxAttempts = 4;
              for (let attempt = 1; attempt <= maxAttempts; attempt++) {
                try {
                  const partFormData = new FormData();
                  partFormData.append('chunk', chunk);
                  partFormData.append('partNumber', String(partNumber));

                  const partRes = await fetch('/api/upload-chunk?action=part', {
                    method: 'POST',
                    body: partFormData,
                  });
                  if (!partRes.ok) {
                    const errData = await partRes.json().catch(() => ({}));
                    throw new Error(errData.error || `Part ${partNumber} failed (HTTP ${partRes.status})`);
                  }
                  partData = await partRes.json();
                  break;
                } catch (err) {
                  if (attempt === maxAttempts) throw err;
                  await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** (attempt - 1)));
                  setUploadStatus(
                    `Uploading ${displayName}... (part ${partNumber}/${totalChunks}, retry ${attempt}/${maxAttempts - 1}) Do not refresh the page.`,
                  );
                }
              }
              if (!partData) {
                throw new Error(`Failed to upload part ${partNumber}`);
              }
              parts.push({ url: partData.url, partNumber: partData.partNumber });
            }

            // Step 2: Extract — backend downloads parts, concatenates, and parses
            // into chunks (no embedding yet), so this request stays under the
            // serverless time limit even for large files.
            setUploadStatus(`Reading ${displayName}... Pictures and charts can take a minute or two. Do not refresh the page.`);
            replaceIds = replaceIdsFor(documentsRef.current, finalFilename);
            const extractRes = await fetch('/api/upload-chunk?action=extract', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ parts, filename: finalFilename, replace_ids: replaceIds }),
            });
            if (!extractRes.ok) {
              const errData = await extractRes.json().catch(() => ({}));
              throw new Error(errData.error || errData.detail || 'Failed to process upload');
            }

            return (await extractRes.json()) as ExtractResponse;
          });
          // Step 3: Embed the parsed chunks in batches from the browser; if that fails
          // partway, delete the half-stored document so no partial copy is left behind.
          await embedOrDiscard(
            () => embedInBatches(extracted, displayName, setUploadStatus),
            () => discardDocument(extracted.document_id),
          );
          data = {
            success: true,
            document_id: extracted.document_id,
            filename: extracted.filename,
            chunks: extracted.total_chunks,
          };
        } else {
          // Small files: same two-phase flow (extract, then embed in batches).
          console.log(`Using direct upload for ${file.name} (${(file.size / 1024 / 1024).toFixed(2)} MB)`);

          formData.append('filename', finalFilename);
          replaceIds = replaceIdsFor(documentsRef.current, finalFilename);
          formData.append('replace_ids', JSON.stringify(replaceIds));

          setUploadStatus(`Reading ${displayName}... Pictures and charts can take a minute or two. Do not refresh the page.`);
          extracted = await againIfReplyLost(async () => {
            const res = await fetch('/api/backend/extract', {
              method: 'POST',
              body: formData,
            });
            if (!res.ok) {
              const errData = await res.json().catch(() => ({}));
              throw new Error(errData.detail || 'Upload failed');
            }
            return (await res.json()) as ExtractResponse;
          });
          await embedOrDiscard(
            () => embedInBatches(extracted, displayName, setUploadStatus),
            () => discardDocument(extracted.document_id),
          );
          data = {
            success: true,
            document_id: extracted.document_id,
            filename: extracted.filename,
            chunks: extracted.total_chunks,
          };
        }

        successCount++;
        const note = describeUnreadVisuals(file.name, extracted.unread);
        if (note) notes.push(note);

        // Show the new document immediately from data we already have. We do
        // NOT refetch from the backend here: Pinecone serverless is eventually
        // consistent, so a just-upserted document is often missing from a query
        // for a few seconds — refetching would make it flicker out of the list.
        if (data.document_id && !data.document_id.startsWith('temp_')) {
          const newDoc: Document = {
            id: data.document_id,
            filename: data.filename,
            chunks: data.chunks,
            uploaded_at: new Date().toISOString(),
          };
          // Drop the documents the backend replaced (exactly `replaceIds`) and add the new
          // one. The ref changes now too: the next file reads it before React re-renders.
          documentsRef.current = withUploadedDocument(documentsRef.current, newDoc, replaceIds);
          setDocuments((prev) => withUploadedDocument(prev, newDoc, replaceIds));
          setSelectedDocIds((prev) => (prev.includes(newDoc.id) ? prev : [...prev, newDoc.id]));
        }
      } catch (err) {
        console.error(`Failed to upload ${file.name}:`, err);
        failCount++;
        firstFailure ??= {
          filename: file.name,
          message: err instanceof Error ? err.message : String(err),
        };
      }
    }

    const summary = summarizeUploads({ successCount, failCount, folderName, firstFailure });
    setUploadStatus(summary.status);
    setUploadError(summary.error);
    setUnreadNotes(notes);

    setIsUploading(false);
    setTimeout(() => setUploadStatus(null), 3000);
  }, []);

  const onDrop = useCallback(async (acceptedFiles: File[], _fileRejections: unknown, event: DropEvent) => {
    // Try to extract folder structure from drag event
    const items = (event as DragEvent).dataTransfer?.items;
    if (items) {
      const filesWithPaths: Array<File & { path?: string }> = [];

      // Helper to traverse directory entries recursively
      const traverseFileTree = async (item: FileSystemEntry, parentPath = ''): Promise<void> => {
        return new Promise((resolve) => {
          if (item.isFile) {
            (item as FileSystemFileEntry).file((file: File) => {
              const fileWithPath = file as File & { path?: string };
              // Build the full path: parentPath already includes trailing slash if not empty
              fileWithPath.path = parentPath + file.name;
              filesWithPaths.push(fileWithPath);
              resolve();
            });
          } else if (item.isDirectory) {
            const dirReader = (item as FileSystemDirectoryEntry).createReader();
            dirReader.readEntries(async (entries: FileSystemEntry[]) => {
              // Add this directory to the path with trailing slash
              const newPath = parentPath + item.name + '/';
              for (const entry of entries) {
                await traverseFileTree(entry, newPath);
              }
              resolve();
            });
          } else {
            resolve();
          }
        });
      };

      // Process all dropped items
      const promises = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i].webkitGetAsEntry();
        if (item) {
          promises.push(traverseFileTree(item, ''));
        }
      }

      await Promise.all(promises);

      if (filesWithPaths.length > 0) {
        await processFiles(filesWithPaths);
        return;
      }
    }

    // Fallback to regular files if no path info available
    await processFiles(acceptedFiles);
  }, [processFiles]);

  // Uploads also wait for the document list to load: each one replaces the documents the
  // list shows at its path, so without the list it would add a duplicate instead.
  const uploadsOff = isUploading || treeWork !== null || !documentsLoaded;

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: {
      'application/pdf': ['.pdf'],
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
      'application/vnd.openxmlformats-officedocument.presentationml.presentation': ['.pptx'],
      'text/plain': ['.txt'],
      'text/markdown': ['.md'],
      'text/csv': ['.csv'],
    },
    disabled: uploadsOff,
  });

  const handleFolderUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files) {
      await processFiles(Array.from(files));
    }
    // Reset input so same folder can be selected again
    e.target.value = '';
  };

  // Every tick change the student makes goes through here, so what they unticked is
  // remembered across reloads. Only a user change writes it: the empty first render
  // can't wipe the stored list.
  const changeSelection = (ids: string[]) => {
    setSelectedDocIds(ids);
    writeStoredList(DESELECTED_KEY, deselectedOf(documents.map((d) => d.id), ids));
  };

  // Every change to the empty folders is computed from the latest list, so one that
  // finishes after an await can't drop a folder another change just added.
  const changeFolders = (update: (folders: string[]) => string[]) => {
    foldersRef.current = update(foldersRef.current);
    setFolders(foldersRef.current);
    writeStoredList(FOLDERS_KEY, foldersRef.current);
  };

  // The tree reports its changes here; the ref lets processFiles see one at once.
  const changeTreeWork = (work: string | null) => {
    treeWorkRef.current = work;
    setTreeWork(work);
  };

  // Save new paths for documents (moves between folders, folder renames). Resolves to the
  // moves that were saved and, unless all were, a message for the student.
  const moveDocuments = async (moves: DocMove[]): Promise<MoveOutcome> => {
    try {
      const res = await fetch('/api/backend/documents/move', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ moves }),
      });
      const outcome = moveOutcome(moves, res.ok, await res.json().catch(() => null));
      // Optimistic, like uploads and deletes: Pinecone applies the change asynchronously.
      if (outcome.saved.length > 0) setDocuments((prev) => applyMoves(prev, outcome.saved));
      return outcome;
    } catch {
      return {
        saved: [],
        error: 'Moving failed. Check your connection, then reload the page to see where your documents are.',
      };
    }
  };

  const deleteDocument = async (id: string) => {
    try {
      const res = await fetch(`/api/backend/documents/${id}`, { method: 'DELETE' });
      if (res.ok) {
        // Optimistic removal, for the same eventual-consistency reason as
        // uploads: a refetch here can still return the just-deleted doc.
        setDocuments((prev) => prev.filter((d) => d.id !== id));
        setSelectedDocIds((prev) => prev.filter((sid) => sid !== id));
      }
    } catch (err) {
      console.error('Delete error:', err);
    }
  };

  const suggestedQuestions = [
    'What are the key concepts in my uploaded materials?',
    'Summarize the main points from my documents',
    'Help me understand the frameworks discussed',
    'What are the practical applications mentioned?',
  ];

  const searchScope = scopeLabel(selectedDocIds, documents.map((d) => d.id), documentsLoaded);

  const handleNewChat = () => {
    if (messages.length > 0 && !confirm('Start a new chat? Current conversation will be cleared.')) {
      return;
    }
    setMessages([]);
    setInput('');
    setError(null);
    setExpandedSources(new Set());
  };

  const toggleSources = (messageIndex: number) => {
    const newExpanded = new Set(expandedSources);
    if (newExpanded.has(messageIndex)) {
      newExpanded.delete(messageIndex);
    } else {
      newExpanded.add(messageIndex);
    }
    setExpandedSources(newExpanded);
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    setIsResizing(true);
  };

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizing) return;

      // Set min width to 240px and max width to 600px
      const newWidth = Math.min(Math.max(e.clientX, 240), 600);
      setSidebarWidth(newWidth);
    };

    const handleMouseUp = () => {
      setIsResizing(false);
    };

    if (isResizing) {
      document.addEventListener('mousemove', handleMouseMove);
      document.addEventListener('mouseup', handleMouseUp);
      // Prevent text selection while resizing
      document.body.style.userSelect = 'none';
      document.body.style.cursor = 'col-resize';
    }

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    };
  }, [isResizing]);

  return (
    <PasswordGate>
      <div className="flex flex-col h-screen">
        {diagnostics && !diagnostics.ok && <SetupDiagnostics result={diagnostics} />}
        <div className="flex flex-1 min-h-0 bg-slate-50">
        {/* Error Banner */}
        {error && (
          <div className="fixed top-0 left-0 right-0 z-50 bg-red-500 text-white px-4 py-2 text-center text-sm">
            {error}
            <button onClick={() => setError(null)} className="ml-4 hover:underline">
              Dismiss
            </button>
          </div>
        )}

        {/* Settings Modal */}
        <SettingsModal
          key={settingsOpen ? 'open' : 'closed'}
          isOpen={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          settings={settings}
          onSave={setSettings}
        />

        {/* Sidebar */}
        <aside
          className="bg-white border-r border-slate-200 flex flex-col overflow-hidden flex-shrink-0 relative"
          style={{
            width: sidebarOpen ? `${sidebarWidth}px` : '0px',
            transition: isResizing ? 'none' : 'width 0.3s'
          }}
        >
          <div className="p-4 border-b border-slate-200">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-semibold text-slate-800">Documents</h2>
              <button
                onClick={() => setSidebarOpen(false)}
                className="p-1 hover:bg-slate-100 rounded lg:hidden"
              >
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>

            {/* Upload Area */}
            <div
              {...getRootProps()}
              className={`border-2 border-dashed rounded-lg p-4 text-center cursor-pointer transition-colors
                ${isDragActive ? 'border-columbia-500 bg-columbia-50' : 'border-slate-300 hover:border-columbia-400 hover:bg-slate-50'}
                ${uploadsOff ? 'opacity-50 cursor-not-allowed' : ''}`}
            >
              <input {...getInputProps()} />
              <Upload className="w-6 h-6 mx-auto mb-2 text-slate-400" />
              <p className="text-sm text-slate-600">
                {isDragActive ? 'Drop files here' : 'Drag & drop files'}
              </p>
              <p className="text-xs text-slate-400 mt-1">PDF, DOCX, PPTX, TXT, MD, CSV</p>
            </div>

            {/* Folder Upload Button */}
            <input
              ref={folderInputRef}
              type="file"
              webkitdirectory=""
              multiple
              className="hidden"
              onChange={handleFolderUpload}
            />
            <button
              onClick={() => folderInputRef.current?.click()}
              disabled={uploadsOff}
              className="w-full mt-2 flex items-center justify-center gap-2 px-3 py-2 text-sm text-slate-600 hover:bg-slate-100 rounded-lg transition-colors disabled:opacity-50"
            >
              <FolderUp className="w-4 h-4" />
              Upload Folder
            </button>

            {uploadStatus && (
              <p
                className={`mt-2 text-sm ${
                  uploadStatus.startsWith('✓')
                    ? 'text-green-600'
                    : uploadStatus.startsWith('✗')
                    ? 'text-red-600'
                    : 'text-slate-600'
                }`}
              >
                {uploadStatus}
              </p>
            )}

            {uploadError && (
              <div role="alert" className="mt-2 rounded border border-red-200 bg-red-50 p-2 text-sm text-red-700">
                <p>{uploadError}</p>
                <button onClick={() => setUploadError(null)} className="mt-1 text-xs underline">
                  Dismiss
                </button>
              </div>
            )}

            {unreadNotes.length > 0 && (
              <div role="status" className="mt-2 rounded border border-amber-200 bg-amber-50 p-2 text-sm text-amber-800">
                <p className="font-medium">Some pictures and charts weren&apos;t read</p>
                <p className="mt-1 text-xs">
                  The copilot can&apos;t answer from these. To try again, upload the file again.
                </p>
                <ul className="mt-1 list-disc space-y-1 pl-4">
                  {/* Two files in a folder can share a name, so the position keys each line. */}
                  {unreadNotes.map((note, i) => (
                    <li key={i}>{note}</li>
                  ))}
                </ul>
                <button onClick={() => setUnreadNotes([])} className="mt-1 text-xs underline">
                  Dismiss
                </button>
              </div>
            )}
          </div>

          {/* Document Tree */}
          <div className="flex-1 overflow-y-auto p-4">
            {/* Always shown, so a student can create folders before uploading anything */}
            <DocumentTree
              documents={documents}
              selectedIds={selectedDocIds}
              onSelectionChange={changeSelection}
              onDelete={deleteDocument}
              folders={folders}
              onFoldersChange={changeFolders}
              onMove={moveDocuments}
              working={treeWork ?? (isUploading ? 'Uploading…' : null)}
              onWorkingChange={changeTreeWork}
            />
          </div>

          {/* Resize Handle */}
          {sidebarOpen && (
            <div
              onMouseDown={handleMouseDown}
              className="absolute top-0 right-0 w-1 h-full cursor-col-resize hover:bg-columbia-400 transition-colors group"
              style={{
                backgroundColor: isResizing ? '#93c5fd' : 'transparent'
              }}
            >
              <div className="absolute top-0 right-0 w-1 h-full group-hover:w-1 group-hover:bg-columbia-500" />
            </div>
          )}
        </aside>

        {/* Main Chat Area */}
        <main className="flex-1 flex flex-col min-w-0">
          {/* Header */}
          <header className="bg-white border-b border-slate-200 px-4 sm:px-6 py-4 flex items-center gap-4">
            <button
              onClick={() => setSidebarOpen(!sidebarOpen)}
              className="p-2 hover:bg-slate-100 rounded-lg transition-colors"
              title={sidebarOpen ? 'Close sidebar' : 'Open sidebar'}
            >
              <Menu className="w-5 h-5 text-slate-600" />
            </button>
            <div className="flex-1">
              <h1 className="text-xl font-semibold text-slate-800">MBA Copilot</h1>
              <div className="flex items-center gap-3">
                <p className="text-sm text-slate-500 hidden sm:block">
                  Searching {searchScope}
                </p>
                {messages.length > 0 && (
                  <div className="hidden sm:flex items-center gap-2">
                    <div className="w-32 h-2 bg-slate-200 rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 ${
                          tokenStats.percentage > 80
                            ? 'bg-red-500'
                            : tokenStats.percentage > 50
                            ? 'bg-yellow-500'
                            : 'bg-green-500'
                        }`}
                        style={{ width: `${tokenStats.percentage}%` }}
                      />
                    </div>
                    <span
                      className={`text-xs font-medium ${
                        tokenStats.percentage > 80
                          ? 'text-red-600'
                          : tokenStats.percentage > 50
                          ? 'text-yellow-600'
                          : 'text-slate-500'
                      }`}
                      title={`${tokenStats.totalTokens.toLocaleString()} / ${tokenStats.contextLimit.toLocaleString()} tokens`}
                    >
                      {tokenStats.percentage}%
                    </span>
                  </div>
                )}
              </div>
            </div>
            <button
              onClick={handleNewChat}
              className="p-2 hover:bg-slate-100 rounded-lg transition-colors"
              title="New Chat"
            >
              <MessageSquarePlus className="w-5 h-5 text-slate-600" />
            </button>
            <button
              onClick={() => setSettingsOpen(true)}
              className="p-2 hover:bg-slate-100 rounded-lg transition-colors"
              title="Settings"
            >
              <Settings className="w-5 h-5 text-slate-600" />
            </button>
          </header>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-6">
            {messages.length === 0 ? (
              <div className="max-w-2xl mx-auto text-center py-8 sm:py-12">
                <Sparkles className="w-12 h-12 mx-auto mb-4 text-columbia-500" />
                <h2 className="text-2xl font-semibold text-slate-800 mb-2">
                  Welcome to MBA Copilot
                </h2>
                <p className="text-slate-600 mb-8">
                  Upload your course materials and ask questions. I&apos;ll help you understand
                  concepts, summarize readings, and prepare for discussions.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {suggestedQuestions.map((q, i) => (
                    <button
                      key={i}
                      onClick={() => setInput(q)}
                      className="p-3 text-left text-sm text-slate-600 bg-white border border-slate-200 rounded-lg hover:border-columbia-400 hover:bg-columbia-50 transition-colors"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="max-w-3xl mx-auto space-y-6">
                {messages.map((msg, i) => (
                  <div
                    key={i}
                    className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[90%] sm:max-w-[85%] ${
                        msg.role === 'user'
                          ? 'bg-columbia-600 text-white'
                          : 'bg-white border border-slate-200'
                      } rounded-2xl px-4 py-3 shadow-sm`}
                    >
                      <div
                        className={`markdown-content ${
                          msg.role === 'user' ? 'text-white' : 'text-slate-700'
                        }`}
                      >
                        <ReactMarkdown>{msg.content}</ReactMarkdown>
                      </div>
                      {msg.sources && msg.sources.length > 0 && (
                        <div className="mt-4 pt-4 border-t border-slate-200">
                          <button
                            onClick={() => toggleSources(i)}
                            className="flex items-center gap-2 text-xs font-semibold text-slate-700 uppercase tracking-wide hover:text-columbia-600 transition-colors w-full"
                          >
                            {expandedSources.has(i) ? (
                              <ChevronDown className="w-4 h-4 text-columbia-500" />
                            ) : (
                              <ChevronRight className="w-4 h-4 text-columbia-500" />
                            )}
                            <span className="w-1 h-4 bg-columbia-500 rounded"></span>
                            Sources Used ({msg.sources.length})
                          </button>
                          {msg.weakMatches && (
                            <p className="mt-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                              No passage reached your Minimum Relevance setting, so these are the closest
                              matches. Your documents may not answer this question.
                            </p>
                          )}
                          {expandedSources.has(i) && (
                            <div className="space-y-2.5 mt-3">
                              {msg.sources.map((source, j) => (
                                <div
                                  key={j}
                                  className="bg-gradient-to-r from-slate-50 to-slate-100 border border-slate-200 rounded-lg p-3 hover:shadow-sm transition-shadow"
                                >
                                  <div className="flex items-start justify-between mb-2">
                                    <div className="flex items-center gap-2 flex-1">
                                      <FileText className="w-3.5 h-3.5 text-columbia-600 flex-shrink-0" />
                                      <span className="font-semibold text-slate-800 text-xs">
                                        {source.filename}
                                      </span>
                                    </div>
                                    <span className="text-xs font-bold text-columbia-600 bg-columbia-100 px-2 py-0.5 rounded-full">
                                      {Math.round(source.score * 100)}%
                                    </span>
                                  </div>
                                  {source.text && (
                                    <p className="text-xs text-slate-600 leading-relaxed italic border-l-2 border-columbia-300 pl-3 py-1 bg-white/50 rounded">
                                      &ldquo;{source.text.length > 200 ? source.text.substring(0, 200) + '...' : source.text}&rdquo;
                                    </p>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
                {isLoading && (
                  <div className="flex justify-start">
                    <div className="bg-white border border-slate-200 rounded-2xl px-4 py-3 shadow-sm">
                      <div className="flex gap-1.5">
                        <div className="w-2 h-2 bg-slate-400 rounded-full loading-dot" />
                        <div className="w-2 h-2 bg-slate-400 rounded-full loading-dot" />
                        <div className="w-2 h-2 bg-slate-400 rounded-full loading-dot" />
                      </div>
                    </div>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>
            )}
          </div>

          {/* Input */}
          <div className="border-t border-slate-200 bg-white p-4">
            <form onSubmit={handleSubmit} className="max-w-3xl mx-auto flex gap-3">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  !documentsLoaded
                    ? (documentsError ?? 'Loading your documents...')
                    : documents.length === 0
                      ? 'Upload documents to get started...'
                      : searchScope === 'no documents'
                        ? 'No documents ticked: tick one in the sidebar to search it...'
                        : `Ask about ${searchScope}...`
                }
                className="flex-1 px-4 py-3 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-columbia-500 focus:border-transparent transition-shadow"
                disabled={isLoading}
              />
              <button
                type="submit"
                disabled={!input.trim() || isLoading || !documentsLoaded}
                className="px-4 py-3 bg-columbia-600 text-white rounded-xl hover:bg-columbia-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                title={documentsLoaded ? 'Send message' : 'Waiting for your documents to load'}
              >
                <Send className="w-5 h-5" />
              </button>
            </form>
          </div>
        </main>
        </div>
      </div>
    </PasswordGate>
  );
}