import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDropzone } from "react-dropzone";
import axios from "axios";
import { motion, AnimatePresence } from "framer-motion";
import { ClipLoader } from "react-spinners";
import {
  FiUploadCloud,
  FiDownload,
  FiCheck,
  FiHelpCircle,
  FiRotateCcw,
  FiPlayCircle,
} from "react-icons/fi";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

type Step = {
  key: string;
  label: string;
};

type TranscriptEntry = {
  index: number;
  start: number; // seconds
  end: number; // seconds
  text: string;
  speaker?: string;
};

type Results = {
  standardSrt?: string;
  diarizedSrt?: string;
  translatedSrt?: string | null;
  biasReport?: string | null;
};

export default function Index() {
  const [file, setFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);

  const [enableDiarization, setEnableDiarization] = useState(false);
  const [censorExplicit, setCensorExplicit] = useState(false);
  const [showConfidence, setShowConfidence] = useState(false);
  const [generateReport, setGenerateReport] = useState(false);
  const [translateTo, setTranslateTo] = useState<string>("none");

  const [processing, setProcessing] = useState(false);
  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [results, setResults] = useState<Results | null>(null);
  const [activeTab, setActiveTab] = useState("standard");

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stepTimerRef = useRef<number | null>(null);
  const streamRef = useRef<EventSource | null>(null);
  const [statusMessage, setStatusMessage] = useState("");
  const BASE_URL = "/api";

  useEffect(() => {
    return () => {
      if (videoUrl) URL.revokeObjectURL(videoUrl);
      if (stepTimerRef.current) window.clearInterval(stepTimerRef.current);
      if (streamRef.current) {
        streamRef.current.close();
        streamRef.current = null;
      }
    };
  }, [videoUrl]);

  const onDrop = useCallback((acceptedFiles: File[]) => {
    const f = acceptedFiles[0];
    if (!f) return;
    setFile(f);
    const objectUrl = URL.createObjectURL(f);
    setVideoUrl(objectUrl);
    setResults(null);
    setCurrentStepIndex(0);
  }, []);

  const { getRootProps, getInputProps, isDragActive, fileRejections } = useDropzone({
    onDrop,
    maxFiles: 1,
    multiple: false,
    accept: {
      "video/mp4": [".mp4"],
      "video/quicktime": [".mov"],
    },
    maxSize: 500 * 1024 * 1024, // 500 MB
  });

  useEffect(() => {
    if (fileRejections.length) {
      const [{ errors }] = fileRejections;
      const msg = errors.map((e) => e.message).join("; ");
      toast.error(msg);
    }
  }, [fileRejections]);

  const steps: Step[] = useMemo(() => {
    const s: Step[] = [
      { key: "extract", label: "Audio Extraction" },
      { key: "transcribe", label: "Transcription" },
    ];
    if (enableDiarization) s.push({ key: "diarize", label: "Identifying Speakers" });
    if (generateReport) s.push({ key: "analyze", label: "Analyzing Content for Bias" });
    s.push({ key: "format", label: "Formatting Subtitles" });
    s.push({ key: "generate", label: "Generating Final Files" });
    return s;
  }, [enableDiarization, generateReport]);

  const startProgress = useCallback(() => {
    setCurrentStepIndex(0);
    if (stepTimerRef.current) window.clearInterval(stepTimerRef.current);
  }, []);

  const stopProgress = useCallback(() => {
    if (stepTimerRef.current) {
      window.clearInterval(stepTimerRef.current);
      stepTimerRef.current = null;
    }
  }, []);

  const handleProcess = async () => {
    if (!file) {
      toast.error("Please upload a video first.");
      return;
    }
    setProcessing(true);
    setResults(null);
    setActiveTab("standard");
    setCurrentStepIndex(0);
    setStatusMessage("");

    try {
      const form = new FormData();
      form.append("video", file);
      form.append("censor", String(censorExplicit));
      form.append("show_confidence", String(showConfidence));
      form.append("diarize_srt", String(enableDiarization));
      form.append("analyze_bias", String(generateReport));
      form.append("translate_to", translateTo === "none" ? "None" : translateTo);

      const uploadRes = await axios.post(`${BASE_URL}/upload`, form, {
        headers: { "Content-Type": "multipart/form-data" },
        timeout: 10 * 60 * 1000,
      });
      const jobId = uploadRes?.data?.job_id as string | undefined;
      if (!jobId) throw new Error("No job_id returned from upload.");

      if (streamRef.current) {
        streamRef.current.close();
        streamRef.current = null;
      }
      const es = new EventSource(`${BASE_URL}/stream/${jobId}`);
      streamRef.current = es;

      es.onmessage = async (ev) => {
        try {
          const payload = JSON.parse(ev.data);
          const status: string | undefined = payload?.status;
          if (status === "error") {
            toast.error(payload?.message || "Processing failed.");
            es.close();
            streamRef.current = null;
            setProcessing(false);
            return;
          }
          if (status === "complete") {
            const r = payload?.results || {};
            const standardUrl: string | undefined = r.standard_srt_url;
            const diarUrl: string | undefined = r.diarized_srt_url;
            const translatedUrl: string | undefined = r.translated_srt_url;
            const reportUrl: string | undefined = r.bias_report_url;
            const biasReportContent: string | undefined = r.bias_report_content;

            const fetchText = async (url?: string) => {
              if (!url) return undefined;
              try {
                const proxyUrl = `${BASE_URL}/fetch?url=${encodeURIComponent(url)}`;
                const res = await fetch(proxyUrl);
                if (!res.ok) return undefined;
                return await res.text();
              } catch {
                return undefined;
              }
            };

            const [standardSrt, diarizedSrt, translatedSrt, reportText] = await Promise.all([
              fetchText(standardUrl),
              fetchText(diarUrl),
              fetchText(translatedUrl),
              fetchText(reportUrl),
            ]);

            setResults({
              standardSrt: standardSrt,
              diarizedSrt: diarizedSrt,
              translatedSrt: translatedSrt ?? null,
              biasReport: biasReportContent ?? reportText ?? null,
            });
            setCurrentStepIndex(steps.length);
            setStatusMessage("Processing complete.");
            toast.success("Processing complete.");
            es.close();
            streamRef.current = null;
            setProcessing(false);
            return;
          }
          if (status) {
            setStatusMessage(String(status));
            const normalize = (s: string) => s.toLowerCase();
            const s = normalize(status);
            const key = s.includes("extracting") ? "extract"
              : s.includes("transcribing") ? "transcribe"
              : s.includes("identifying speakers") ? "diarize"
              : s.includes("analyzing content for bias") ? "analyze"
              : s.includes("formatting subtitles") ? "format"
              : s.includes("generating final files") ? "generate"
              : null;
            if (key) {
              const idx = steps.findIndex((st) => st.key === key);
              if (idx >= 0) setCurrentStepIndex(idx);
            }
          }
        } catch {
          // ignore non-JSON SSE keep-alives
        }
      };

      es.onerror = () => {
        // Allow EventSource to auto-reconnect; user will continue to see status updates
      };
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || "Failed to start processing.");
      setProcessing(false);
    }
  };

  const resetAll = () => {
    setFile(null);
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    setVideoUrl(null);
    if (streamRef.current) {
      streamRef.current.close();
      streamRef.current = null;
    }
    setEnableDiarization(false);
    setCensorExplicit(false);
    setShowConfidence(false);
    setGenerateReport(false);
    setTranslateTo("none");
    setProcessing(false);
    setResults(null);
    setCurrentStepIndex(0);
    setStatusMessage("");
  };

  const hasResults = !!(results?.standardSrt || results?.diarizedSrt || results?.translatedSrt || results?.biasReport);

  const parsedEntries = useMemo<TranscriptEntry[]>(() => {
    const src = results?.diarizedSrt || results?.standardSrt;
    if (!src) return [];
    return parseSrt(src);
  }, [results]);

  const canShowDiarized = enableDiarization && !!results?.diarizedSrt;
  const canShowTranslated = translateTo !== "none" && !!results?.translatedSrt;
  const canShowReport = !!(generateReport && results?.biasReport);

  return (
    <main className="px-4 py-10">
      <div className="mx-auto w-full max-w-[1100px] space-y-6">
        <header className="text-center">
          <h1 className="text-3xl md:text-4xl font-bold text-foreground">
            Subtitle Generation Tool
          </h1>
          <p className="mt-2 text-sm md:text-base text-muted-foreground">
            Generate, analyze, and translate subtitles for your video content with the power of AI.
          </p>
        </header>

        <section className="rounded-xl border bg-card/70 backdrop-blur-md p-4 md:p-6">
          {/* Step 1: Upload */}
          <div className="space-y-3">
            <h2 className="text-lg font-semibold">1. Upload Media</h2>
            {!videoUrl ? (
              <div
                {...getRootProps()}
                className={cn(
                  "relative flex min-h-[12rem] cursor-pointer items-center justify-center rounded-lg border-2 border-dashed p-6 transition-colors",
                  isDragActive ? "bg-muted/20" : "bg-card/60",
                )}
                style={{ borderColor: "#144552" }}
              >
                <input {...getInputProps()} />
                <div className="flex flex-col items-center text-center gap-2">
                  <FiUploadCloud className="text-2xl" />
                  <p className="text-sm text-muted-foreground">
                    Drag & drop your video file here, or click to select a file.
                  </p>
                  <p className="text-xs text-muted-foreground/80">MP4 or MOV up to 500MB</p>
                </div>
              </div>
            ) : (
              <div className="rounded-lg overflow-hidden border">
                <video ref={videoRef} controls className="w-full h-auto">
                  <source src={videoUrl} />
                  Your browser does not support the video tag.
                </video>
              </div>
            )}
          </div>

          {/* Step 2: Options */}
          <AnimatePresence mode="wait">
            {videoUrl && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.25 }}
                className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6"
              >
                <div className="space-y-3 rounded-lg border bg-card/50 p-4">
                  <h3 className="font-semibold text-sm tracking-wide uppercase text-muted-foreground">Subtitle Generation</h3>

                  <OptionRow
                    label="Enable Speaker Diarization"
                    checked={enableDiarization}
                    onCheckedChange={setEnableDiarization}
                    tooltip="Identifies different speakers and labels lines like [SPEAKER_01]."
                  />

                  <OptionRow
                    label="Censor Explicit Content"
                    checked={censorExplicit}
                    onCheckedChange={setCensorExplicit}
                    tooltip="Automatically redacts explicit language in the output subtitles."
                  />
                </div>

                <div className="space-y-3 rounded-lg border bg-card/50 p-4">
                  <h3 className="font-semibold text-sm tracking-wide uppercase text-muted-foreground">Analysis & Translation</h3>

                  <OptionRow
                    label="Show Transcription Confidence (Color-coded)"
                    checked={showConfidence}
                    onCheckedChange={setShowConfidence}
                    tooltip="Visually highlight words by transcription confidence levels."
                  />

                  <OptionRow
                    label="Generate Bias & Content Report"
                    checked={generateReport}
                    onCheckedChange={setGenerateReport}
                    tooltip="Creates a text report detecting potential bias and sensitive content."
                  />

                  <div className="grid gap-2">
                    <Label className="flex items-center gap-2">
                      Translate to:
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="opacity-80 inline-flex items-center"><FiHelpCircle /></span>
                        </TooltipTrigger>
                        <TooltipContent>
                          Choose a language to produce a translated subtitle file.
                        </TooltipContent>
                      </Tooltip>
                    </Label>
                    <Select onValueChange={setTranslateTo} value={translateTo}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select language" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">None</SelectItem>
                        <SelectItem value="en">English</SelectItem>
                        <SelectItem value="hi">Hindi</SelectItem>
                        <SelectItem value="mr">Marathi</SelectItem>
                        <SelectItem value="te">Telugu</SelectItem>
                        <SelectItem value="ta">Tamil</SelectItem>
                        <SelectItem value="kn">Kannada</SelectItem>
                        <SelectItem value="es">Spanish</SelectItem>
                        <SelectItem value="fr">French</SelectItem>
                        <SelectItem value="de">German</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Step 3: Process */}
          <div className="mt-6 flex flex-col items-center gap-3">
            <Button
              onClick={handleProcess}
              disabled={!file || processing}
              className="bg-[#006466] hover:bg-[#4d194d] text-white px-6"
            >
              <span className="text-base">✨ Process Video</span>
            </Button>
            <div className="min-h-9">
              <AnimatePresence mode="wait">
                {processing && (
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="flex flex-col items-center gap-2"
                  >
                    <ClipLoader color="#E0E0E0" size={22} />
                    <div className="text-xs text-muted-foreground">{statusMessage || (currentStepIndex < steps.length ? `${steps[Math.min(currentStepIndex, steps.length-1)]?.label}...` : "Finalizing...")}</div>
                    <StatusCheckpoints steps={steps} current={currentStepIndex} />
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {hasResults && (
              <Button onClick={resetAll} variant="outline" className="mt-2">
                <FiRotateCcw /> Process Another Video
              </Button>
            )}
          </div>
        </section>

        {/* Step 4: Results */}
        <AnimatePresence mode="wait">
          {hasResults && (
            <motion.section
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.25 }}
              className="rounded-xl border bg-card/70 backdrop-blur-md p-4 md:p-6"
            >
              <h2 className="text-lg font-semibold mb-3">4. Review & Download Results</h2>

              <Tabs value={activeTab} onValueChange={setActiveTab}>
                <TabsList className="bg-muted/30">
                  <TabsTrigger value="standard">Standard Subtitles</TabsTrigger>
                  {canShowDiarized && (
                    <TabsTrigger value="diarized">Diarized Subtitles</TabsTrigger>
                  )}
                  {canShowTranslated && (
                    <TabsTrigger value="translated">Translated Subtitles</TabsTrigger>
                  )}
                  {canShowReport && (
                    <TabsTrigger value="report">Bias & Content Report</TabsTrigger>
                  )}
                </TabsList>

                <TabsContent value="standard" className="mt-4">
                  <ResultPanel
                    title="Standard Subtitles"
                    description="Download the standard SRT subtitles."
                    disabled={!results?.standardSrt}
                    onDownload={() =>
                      downloadTextAsFile(results?.standardSrt || "", "subtitles.srt")
                    }
                  />
                  <TranscriptPreview
                    entries={parsedEntries}
                    onSeek={(t) => {
                      if (videoRef.current) {
                        videoRef.current.currentTime = t;
                        videoRef.current.play();
                      }
                    }}
                    onChange={(i, text) => {
                      // update local view only;
                      // exporting will reflect from entries
                      const src = results?.diarizedSrt || results?.standardSrt || "";
                      const entries = parseSrt(src);
                      const updated = entries.map((e) =>
                        e.index === i ? { ...e, text } : e,
                      );
                      const srt = buildSrt(updated);
                      if (results?.diarizedSrt) {
                        setResults({ ...results, diarizedSrt: srt });
                      } else {
                        setResults({ ...results, standardSrt: srt });
                      }
                    }}
                  />
                </TabsContent>

                {canShowDiarized && (
                  <TabsContent value="diarized" className="mt-4">
                    <ResultPanel
                      title="Diarized Subtitles"
                      description="Download the speaker-labeled SRT file."
                      disabled={!results?.diarizedSrt}
                      onDownload={() =>
                        downloadTextAsFile(results?.diarizedSrt || "", "subtitles_diarized.srt")
                      }
                    />
                  </TabsContent>
                )}

                {canShowTranslated && (
                  <TabsContent value="translated" className="mt-4">
                    <ResultPanel
                      title="Translated Subtitles"
                      description="Download the translated SRT file."
                      disabled={!results?.translatedSrt}
                      onDownload={() =>
                        downloadTextAsFile(
                          results?.translatedSrt || "",
                          `subtitles_${translateTo}.srt`,
                        )
                      }
                    />
                  </TabsContent>
                )}

                {canShowReport && (
                  <TabsContent value="report" className="mt-4">
                    <div className="flex items-center justify-between gap-3 mb-3">
                      <div>
                        <h3 className="text-base font-semibold">Bias & Content Report</h3>
                        <p className="text-sm text-muted-foreground">Review the generated analysis.</p>
                      </div>
                      <Button
                        onClick={() => downloadTextAsFile(results?.biasReport || "", "bias_report.txt")}
                        className="bg-[#006466] hover:bg-[#4d194d] text-white"
                      >
                        <FiDownload /> Download Report
                      </Button>
                    </div>
                    <pre className="max-h-[360px] overflow-auto rounded-lg border bg-background/40 p-4 text-sm leading-relaxed whitespace-pre-wrap">
                      {results?.biasReport}
                    </pre>
                  </TabsContent>
                )}
              </Tabs>
            </motion.section>
          )}
        </AnimatePresence>

        {/* Footer note */}
        <p className="text-center text-xs text-muted-foreground/70">
          Tip: Click any subtitle line to jump the video to that timestamp. Edit text inline and re-download.
        </p>
      </div>
    </main>
  );
}

function OptionRow({
  label,
  checked,
  onCheckedChange,
  tooltip,
}: {
  label: string;
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
  tooltip: string;
}) {
  return (
    <label className="flex items-start gap-3">
      <Checkbox
        checked={checked}
        onCheckedChange={(v) => onCheckedChange(Boolean(v))}
        className="mt-0.5"
      />
      <div className="grid gap-1">
        <span className="text-sm">{label}</span>
        <div className="flex items-center gap-1 text-xs text-muted-foreground">
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="inline-flex items-center gap-1 underline decoration-dotted underline-offset-2 cursor-help">
                <FiHelpCircle /> Learn more
              </span>
            </TooltipTrigger>
            <TooltipContent className="max-w-xs">{tooltip}</TooltipContent>
          </Tooltip>
        </div>
      </div>
    </label>
  );
}

function StatusCheckpoints({ steps, current }: { steps: Step[]; current: number }) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-muted-foreground">
      {steps.map((s, idx) => {
        const done = idx < current;
        const active = idx === current;
        return (
          <div key={s.key} className="flex items-center gap-1.5">
            <span
              className={cn(
                "inline-flex h-5 w-5 items-center justify-center rounded-full border",
                done ? "bg-primary text-primary-foreground border-transparent" : active ? "bg-muted/40" : "bg-background/40",
              )}
            >
              {done ? <FiCheck className="h-3.5 w-3.5" /> : active ? (
                <ClipLoader size={12} color="#E0E0E0" />
              ) : (
                <FiPlayCircle className="h-3.5 w-3.5 opacity-60" />
              )}
            </span>
            <span className={cn(done && "text-foreground")}>{s.label}</span>
            {idx < steps.length - 1 && <span className="opacity-40">→</span>}
          </div>
        );
      })}
    </div>
  );
}

function ResultPanel({
  title,
  description,
  onDownload,
  disabled,
}: {
  title: string;
  description: string;
  onDownload: () => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div>
        <h3 className="text-base font-semibold">{title}</h3>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      <Button
        onClick={onDownload}
        disabled={disabled}
        className="bg-[#006466] hover:bg-[#4d194d] text-white"
      >
        <FiDownload /> Download
      </Button>
    </div>
  );
}

function TranscriptPreview({
  entries,
  onSeek,
  onChange,
}: {
  entries: TranscriptEntry[];
  onSeek: (time: number) => void;
  onChange: (index: number, text: string) => void;
}) {
  if (!entries.length) return null;
  return (
    <div className="mt-5 rounded-lg border bg-background/40 p-3">
      <h4 className="text-sm font-semibold mb-2 flex items-center gap-2">
        Transcript Preview
        <span className="text-xs text-muted-foreground font-normal">(click a line to jump, click text to edit)</span>
      </h4>
      <ul className="max-h-[360px] overflow-auto space-y-2">
        {entries.map((e) => (
          <li key={e.index} className="grid grid-cols-[100px_1fr_88px] items-start gap-3 rounded-md border bg-card/60 p-2">
            <button
              className="text-left text-xs text-muted-foreground hover:text-foreground transition-colors"
              onClick={() => onSeek(e.start)}
              title="Seek to timestamp"
            >
              {formatTime(e.start)} – {formatTime(e.end)}
            </button>
            <EditableText
              value={e.text}
              onChange={(t) => onChange(e.index, t)}
            />
            <div className="text-right text-xs text-muted-foreground pt-1">
              {e.speaker || ""}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function EditableText({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(value);
  useEffect(() => setVal(value), [value]);
  return (
    <div
      className={cn(
        "rounded-md border bg-background/50 px-2 py-1 text-sm leading-relaxed",
        editing ? "ring-2 ring-ring" : "",
      )}
      onClick={() => setEditing(true)}
      onBlur={() => setEditing(false)}
    >
      <textarea
        value={val}
        onChange={(e) => {
          setVal(e.target.value);
          onChange(e.target.value);
        }}
        className="w-full resize-y bg-transparent outline-none"
        rows={2}
      />
    </div>
  );
}

function downloadTextAsFile(text: string, filename: string) {
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// Utilities: SRT parsing/building
function parseSrt(srt: string): TranscriptEntry[] {
  const blocks = srt
    .replace(/\r/g, "")
    .split(/\n\n+/)
    .map((b) => b.trim())
    .filter(Boolean);
  const entries: TranscriptEntry[] = [];
  for (const block of blocks) {
    const lines = block.split("\n");
    if (lines.length < 2) continue;
    const index = Number(lines[0]);
    const timeMatch = lines[1].match(
      /(\d\d:\d\d:\d\d,\d{3})\s*-->\s*(\d\d:\d\d:\d\d,\d{3})/,
    );
    if (!timeMatch) continue;
    const start = srtTimeToSeconds(timeMatch[1]);
    const end = srtTimeToSeconds(timeMatch[2]);
    const text = lines.slice(2).join("\n");
    let speaker: string | undefined = undefined;
    const sp = text.match(/\[(SPEAKER[^\]]+)\]/i);
    if (sp) speaker = sp[1];
    entries.push({ index, start, end, text, speaker });
  }
  return entries.sort((a, b) => a.index - b.index);
}

function buildSrt(entries: TranscriptEntry[]): string {
  return entries
    .map((e) => {
      const idx = String(e.index);
      const line = `${secondsToSrtTime(e.start)} --> ${secondsToSrtTime(e.end)}`;
      return [idx, line, e.text].join("\n");
    })
    .join("\n\n");
}

function srtTimeToSeconds(t: string): number {
  const [hh, mm, rest] = t.split(":");
  const [ss, ms] = rest.split(",");
  return Number(hh) * 3600 + Number(mm) * 60 + Number(ss) + Number(ms) / 1000;
}

function secondsToSrtTime(sec: number): string {
  const hours = Math.floor(sec / 3600)
    .toString()
    .padStart(2, "0");
  const minutes = Math.floor((sec % 3600) / 60)
    .toString()
    .padStart(2, "0");
  const seconds = Math.floor(sec % 60)
    .toString()
    .padStart(2, "0");
  const milliseconds = Math.floor((sec % 1) * 1000)
    .toString()
    .padStart(3, "0");
  return `${hours}:${minutes}:${seconds},${milliseconds}`;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const totalSeconds = Math.floor(sec);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const hh = hours.toString().padStart(2, "0");
  const mm = minutes.toString().padStart(2, "0");
  const ss = seconds.toString().padStart(2, "0");
  return hours > 0 ? `${hh}:${mm}:${ss}` : `${mm}:${ss}`;
}
