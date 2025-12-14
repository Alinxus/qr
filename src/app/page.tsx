"use client";

import { BrowserQRCodeReader } from "@zxing/browser";
import { useEffect, useMemo, useRef, useState } from "react";
import QRCode from "react-qr-code";

type ClassItem = {
  id: string;
  name: string;
  grade: string;
  teacher: string;
  schedule: string;
};

type Student = {
  id: string;
  name: string;
  classId: string;
  guardian?: string;
  qrPayload: string;
};

type AttendanceRecord = {
  id: string;
  studentId: string;
  classId: string;
  status: "Present" | "Late" | "Absent";
  timestamp: string;
  source: string;
};

type SchoolData = {
  classes: ClassItem[];
  students: Student[];
  records: AttendanceRecord[];
};

type ScanPayload = {
  studentId: string;
  classId: string;
};

const STORAGE_KEY = "campus-qr-attendance-v1";

const encodePayload = (value: ScanPayload) => {
  const text = JSON.stringify(value);
  if (typeof btoa === "function") return btoa(text);
  if (typeof Buffer !== "undefined") return Buffer.from(text, "utf-8").toString("base64");
  return text;
};

const decodePayload = (value: string): ScanPayload | null => {
  try {
    if (typeof atob === "function") return JSON.parse(atob(value));
    if (typeof Buffer !== "undefined") return JSON.parse(Buffer.from(value, "base64").toString("utf-8"));
    return JSON.parse(value);
  } catch {
    return null;
  }
};

const createId = (prefix: string) => {
  const random =
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : Math.random().toString(16).slice(2);
  return `${prefix}-${random}`;
};

const isSameDay = (a: string, b: string) => new Date(a).toDateString() === new Date(b).toDateString();

const formatDate = (value: string) =>
  new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(new Date(value));

const formatTime = (value: string) =>
  new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" }).format(new Date(value));

const seedData = (): SchoolData => {
  const classes: ClassItem[] = [
    { id: "cls-7a", name: "Homeroom 7A", grade: "7", teacher: "Ms. Patel", schedule: "08:00 - 08:50" },
    { id: "cls-8b", name: "Science 8B", grade: "8", teacher: "Mr. Lopez", schedule: "09:00 - 09:50" },
    { id: "cls-9c", name: "Math 9C", grade: "9", teacher: "Ms. Chen", schedule: "10:00 - 10:50" },
  ];

  const students: Student[] = [
    { id: "stu-101", name: "Aiden Moore", classId: "cls-7a", guardian: "Lisa Moore", qrPayload: encodePayload({ studentId: "stu-101", classId: "cls-7a" }) },
    { id: "stu-102", name: "Riya Desai", classId: "cls-7a", guardian: "Raj Desai", qrPayload: encodePayload({ studentId: "stu-102", classId: "cls-7a" }) },
    { id: "stu-201", name: "Leo Johnson", classId: "cls-8b", guardian: "Carla Johnson", qrPayload: encodePayload({ studentId: "stu-201", classId: "cls-8b" }) },
    { id: "stu-301", name: "Sophia Kim", classId: "cls-9c", guardian: "Daniel Kim", qrPayload: encodePayload({ studentId: "stu-301", classId: "cls-9c" }) },
    { id: "stu-302", name: "Mateo Alvarez", classId: "cls-9c", guardian: "Julia Alvarez", qrPayload: encodePayload({ studentId: "stu-302", classId: "cls-9c" }) },
  ];

  const records: AttendanceRecord[] = [
    {
      id: "rec-seed-1",
      studentId: "stu-101",
      classId: "cls-7a",
      status: "Present",
      timestamp: "2024-09-02T08:05:00.000Z",
      source: "Seed",
    },
    {
      id: "rec-seed-2",
      studentId: "stu-102",
      classId: "cls-7a",
      status: "Late",
      timestamp: "2024-09-02T08:10:00.000Z",
      source: "Seed",
    },
    {
      id: "rec-seed-3",
      studentId: "stu-201",
      classId: "cls-8b",
      status: "Present",
      timestamp: "2024-09-02T09:02:00.000Z",
      source: "Seed",
    },
  ];

  return { classes, students, records };
};

export default function Home() {
  const [data, setData] = useState<SchoolData | null>(null);
  const [classForm, setClassForm] = useState({ name: "", grade: "", teacher: "", schedule: "" });
  const [studentForm, setStudentForm] = useState({ name: "", classId: "", guardian: "" });
  const [manualMark, setManualMark] = useState<{ studentId: string; status: AttendanceRecord["status"] }>({
    studentId: "",
    status: "Present",
  });
  const [filters, setFilters] = useState({ classId: "", search: "" });
  const [scanStatus, setScanStatus] = useState<{ tone: "ok" | "warn" | "error"; text: string } | null>(null);
  const [scanActive, setScanActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const stored = typeof window !== "undefined" ? localStorage.getItem(STORAGE_KEY) : null;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setData(stored ? JSON.parse(stored) : seedData());
  }, []);

  useEffect(() => {
    if (data && typeof window !== "undefined") {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    }
  }, [data]);

  const upsertRecord = (studentId: string, classId: string, status: AttendanceRecord["status"], source: string) => {
    setData((prev) => {
      const current = prev ?? seedData();
      const now = new Date().toISOString();
      const nextRecords = [...current.records];
      const index = nextRecords.findIndex(
        (item) => item.studentId === studentId && item.classId === classId && isSameDay(item.timestamp, now)
      );
      if (index >= 0) {
        nextRecords[index] = { ...nextRecords[index], status, timestamp: now, source };
      } else {
        nextRecords.unshift({ id: createId("rec"), studentId, classId, status, timestamp: now, source });
      }
      return { ...current, records: nextRecords };
    });
  };

  const handleScan = (value: string) => {
    const payload = decodePayload(value);
    if (!payload) {
      setScanStatus({ tone: "warn", text: "Code not recognized" });
      return;
    }
    const student = data?.students.find((s) => s.id === payload.studentId);
    const course = data?.classes.find((c) => c.id === payload.classId);
    if (!student || !course) {
      setScanStatus({ tone: "warn", text: "Student or class not found" });
      return;
    }
    upsertRecord(student.id, course.id, "Present", "QR scan");
    setScanStatus({ tone: "ok", text: `${student.name} marked present in ${course.name}` });
  };

  const handleAddClass = () => {
    if (!data || !classForm.name || !classForm.grade || !classForm.teacher || !classForm.schedule) return;
    setData((prev) => {
      if (!prev) return prev;
      const newClass: ClassItem = { id: createId("cls"), ...classForm };
      return { ...prev, classes: [...prev.classes, newClass] };
    });
    setClassForm({ name: "", grade: "", teacher: "", schedule: "" });
  };

  const handleAddStudent = () => {
    if (!data) return;
    const classId = studentForm.classId || data.classes[0]?.id || "";
    if (!studentForm.name || !classId) return;
    setData((prev) => {
      if (!prev) return prev;
      const id = createId("stu");
      const qrPayload = encodePayload({ studentId: id, classId });
      const student: Student = { id, ...studentForm, classId, qrPayload };
      return { ...prev, students: [...prev.students, student] };
    });
    setStudentForm((prev) => ({ name: "", classId: classId || prev.classId, guardian: "" }));
  };

  const handleManualMark = () => {
    if (!data || !manualMark.studentId) return;
    const student = data.students.find((s) => s.id === manualMark.studentId);
    if (!student) return;
    upsertRecord(student.id, student.classId, manualMark.status, "Manual");
    setScanStatus({ tone: "ok", text: `${student.name} marked ${manualMark.status.toLowerCase()}` });
  };

  const filteredStudents = useMemo(() => {
    if (!data) return [];
    const term = filters.search.toLowerCase();
    return data.students.filter((student) => {
      const matchesClass = filters.classId ? student.classId === filters.classId : true;
      const matchesSearch = term
        ? student.name.toLowerCase().includes(term) || student.guardian?.toLowerCase().includes(term)
        : true;
      return matchesClass && matchesSearch;
    });
  }, [data, filters.classId, filters.search]);

  const filteredRecords = useMemo(() => {
    if (!data) return [];
    const term = filters.search.toLowerCase();
    return data.records
      .filter((record) => {
        const matchesClass = filters.classId ? record.classId === filters.classId : true;
        const student = data.students.find((s) => s.id === record.studentId);
        const matchesSearch = term && student?.name ? student.name.toLowerCase().includes(term) : true;
        return matchesClass && matchesSearch;
      })
      .slice(0, 12);
  }, [data, filters.classId, filters.search]);

  const todayRecords = useMemo(() => {
    if (!data) return [];
    const today = new Date().toISOString();
    return data.records.filter((record) => isSameDay(record.timestamp, today));
  }, [data]);

  const presentToday = todayRecords.filter((r) => r.status === "Present").length;
  const lateToday = todayRecords.filter((r) => r.status === "Late").length;
  const attendanceRate = data ? Math.round((presentToday / Math.max(1, data.students.length)) * 100) : 0;

  const decodeImageFile = async (file: File) => {
    setUploadError(null);
    setScanStatus({ tone: "warn", text: "Decoding image..." });
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    try {
      const reader = new BrowserQRCodeReader();
      const result = await reader.decodeFromImageUrl(dataUrl);
      handleScan(result.getText());
      setScanStatus({ tone: "ok", text: "QR decoded from image" });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unable to read QR";
      setUploadError(message);
      setScanStatus({ tone: "error", text: message });
    }
  };

  if (!data) {
    return (
      <main className="min-h-screen bg-[#030711] text-white">
        <div className="mx-auto flex max-w-5xl flex-col gap-10 px-6 py-20">
          <div className="h-14 w-64 rounded-2xl bg-white/5" />
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {[1, 2, 3, 4].map((key) => (
              <div key={key} className="h-28 rounded-2xl bg-white/5" />
            ))}
          </div>
          <div className="h-96 rounded-3xl bg-white/5" />
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#030711] text-white">
      <div className="mx-auto flex max-w-7xl flex-col gap-8 px-6 py-10">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm uppercase tracking-wide text-slate-300">Attendance control</p>
              <h1 className="text-3xl font-semibold text-white">Campus QR Console</h1>
              <p className="text-sm text-slate-300">Scan, enroll, and track classes in one place</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <button
                onClick={() => setData(seedData())}
                className="rounded-xl bg-white/10 px-4 py-2 text-sm font-medium text-white transition hover:bg-white/20"
              >
                Reset with demo data
              </button>
              <button
                onClick={() => setFilters({ classId: "", search: "" })}
                className="rounded-xl border border-white/10 px-4 py-2 text-sm font-medium text-white transition hover:border-white/20"
              >
                Clear filters
              </button>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Classes" value={data.classes.length.toString()} accent="from-sky-500/80 to-sky-300/70" />
            <StatCard label="Students" value={data.students.length.toString()} accent="from-emerald-500/80 to-emerald-300/70" />
            <StatCard
              label="Present today"
              value={`${presentToday}/${data.students.length}`}
              accent="from-violet-500/80 to-fuchsia-400/70"
            />
            <StatCard label="Late today" value={lateToday.toString()} accent="from-amber-500/80 to-orange-400/70" />
          </div>
          <div className="rounded-2xl bg-white/5 p-4 text-sm text-slate-200 ring-1 ring-white/5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-400/40 flex items-center justify-center font-semibold">
                  {attendanceRate}%
                </div>
                <div>
                  <p className="text-sm font-medium text-white">Live attendance rate</p>
                  <p className="text-xs text-slate-300">
                    Based on unique scans recorded today. Refresh rate tied to new check-ins.
                  </p>
                </div>
              </div>
              <div className="flex gap-2 text-xs">
                <span className="rounded-full bg-emerald-500/20 px-3 py-1 text-emerald-100 ring-1 ring-emerald-400/40">
                  Present {presentToday}
                </span>
                <span className="rounded-full bg-amber-500/20 px-3 py-1 text-amber-100 ring-1 ring-amber-400/40">
                  Late {lateToday}
                </span>
                <span className="rounded-full bg-slate-500/20 px-3 py-1 text-slate-100 ring-1 ring-slate-400/40">
                  Total {data.students.length}
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2 space-y-6">
            <div className="rounded-3xl bg-white/5 p-6 ring-1 ring-white/5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm text-slate-300">Scan station</p>
                  <h2 className="text-xl font-semibold text-white">QR check-in</h2>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {scanStatus ? (
                    <span
                      className={`rounded-full px-3 py-1 text-xs font-medium ${
                        scanStatus.tone === "ok"
                          ? "bg-emerald-500/20 text-emerald-100 ring-1 ring-emerald-400/40"
                          : scanStatus.tone === "warn"
                            ? "bg-amber-500/20 text-amber-100 ring-1 ring-amber-400/40"
                            : "bg-rose-500/20 text-rose-100 ring-1 ring-rose-400/40"
                      }`}
                    >
                      {scanStatus.text}
                    </span>
                  ) : (
                    <span className="rounded-full bg-white/5 px-3 py-1 text-xs text-slate-300 ring-1 ring-white/10">
                      Waiting for next scan
                    </span>
                  )}
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className="rounded-xl border border-white/15 px-3 py-2 text-xs font-semibold text-white transition hover:border-white/40"
                  >
                    Upload QR image
                  </button>
                  <button
                    onClick={() => {
                      setScanActive((prev) => !prev);
                      setCameraError(null);
                      setUploadError(null);
                      setScanStatus((prev) =>
                        prev?.tone === "error" ? prev : { tone: "ok", text: prev ? prev.text : "Scanner ready" }
                      );
                    }}
                    className={`rounded-xl px-3 py-2 text-xs font-semibold ring-1 transition ${
                      scanActive
                        ? "bg-rose-500 text-white ring-rose-400/50 hover:bg-rose-400"
                        : "bg-emerald-500 text-black ring-emerald-400/60 hover:bg-emerald-400"
                    }`}
                  >
                    {scanActive ? "Stop scan" : "Start scan"}
                  </button>
                </div>
              </div>

              <div className="mt-4 grid gap-4 lg:grid-cols-[1.2fr_1fr]">
                <div className="rounded-2xl bg-black/30 p-4 ring-1 ring-white/10">
                  <div className="aspect-video overflow-hidden rounded-xl bg-black">
                    {scanActive ? (
                      <ZXingScanner
                        active={scanActive}
                        onDecode={(value) => {
                          setCameraError(null);
                          handleScan(value);
                        }}
                        onError={(message) => {
                          setCameraError(message);
                          setScanStatus({ tone: "error", text: message });
                        }}
                      />
                    ) : (
                      <div className="flex h-full items-center justify-center text-sm text-slate-400">
                        Scanner paused. Start scan to enable camera.
                      </div>
                    )}
                  </div>
                  <div className="mt-3 flex items-center justify-between text-xs text-slate-300">
                    <span>Auto-marks Present when a valid code is scanned</span>
                    <span
                      className={`rounded-full px-3 py-1 ring-1 ${
                        scanActive
                          ? "bg-emerald-500/20 text-emerald-100 ring-emerald-400/40"
                          : "bg-white/5 text-slate-200 ring-white/10"
                      }`}
                    >
                      {scanActive ? "Live" : "Paused"}
                    </span>
                  </div>
                  {cameraError && (
                    <div className="mt-3 rounded-xl bg-rose-500/15 px-3 py-2 text-xs text-rose-100 ring-1 ring-rose-400/40">
                      {cameraError}. Check browser permissions and active camera, then restart scan.
                    </div>
                  )}
                  {uploadError && (
                    <div className="mt-3 rounded-xl bg-rose-500/15 px-3 py-2 text-xs text-rose-100 ring-1 ring-rose-400/40">
                      {uploadError}. Try another image or re-download the QR.
                    </div>
                  )}
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) decodeImageFile(file);
                      e.target.value = "";
                    }}
                  />
                </div>

                <div className="flex flex-col gap-4 rounded-2xl bg-white/5 p-4 ring-1 ring-white/10">
                  <div>
                    <p className="text-sm font-medium text-white">Manual override</p>
                    <p className="text-xs text-slate-300">Update a student if a badge fails</p>
                  </div>
                  <div className="space-y-3">
                    <select
                      value={manualMark.studentId}
                      onChange={(e) => setManualMark((prev) => ({ ...prev, studentId: e.target.value }))}
                      className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none ring-0 focus:border-white/30"
                    >
                      <option value="">Select student</option>
                      {data.students.map((student) => (
                        <option key={student.id} value={student.id}>
                          {student.name}
                        </option>
                      ))}
                    </select>
                    <div className="flex gap-3">
                      {["Present", "Late", "Absent"].map((status) => (
                        <button
                          key={status}
                          onClick={() => setManualMark((prev) => ({ ...prev, status: status as AttendanceRecord["status"] }))}
                          className={`flex-1 rounded-xl px-3 py-2 text-sm font-medium ring-1 transition ${
                            manualMark.status === status
                              ? "bg-white text-black ring-white/60"
                              : "bg-black/30 text-white ring-white/10 hover:ring-white/30"
                          }`}
                        >
                          {status}
                        </button>
                      ))}
                    </div>
                    <button
                      onClick={handleManualMark}
                      className="w-full rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-black transition hover:bg-emerald-400"
                    >
                      Save status
                    </button>
                  </div>
                  <div className="rounded-xl bg-black/30 p-3 text-xs text-slate-200 ring-1 ring-white/10">
                    <p className="font-semibold text-white">Last 3 check-ins</p>
                    <div className="mt-2 space-y-2">
                      {data.records.slice(0, 3).map((record) => {
                        const student = data.students.find((s) => s.id === record.studentId);
                        const course = data.classes.find((c) => c.id === record.classId);
                        return (
                          <div key={record.id} className="flex items-center justify-between rounded-lg bg-white/5 px-3 py-2">
                            <div>
                              <p className="text-sm text-white">{student?.name ?? "Unknown"}</p>
                              <p className="text-xs text-slate-400">
                                {course?.name ?? "Class"} • {formatTime(record.timestamp)}
                              </p>
                            </div>
                            <span
                              className={`rounded-full px-3 py-1 text-xs font-semibold ${
                                record.status === "Present"
                                  ? "bg-emerald-500/20 text-emerald-100 ring-1 ring-emerald-400/40"
                                  : record.status === "Late"
                                    ? "bg-amber-500/20 text-amber-100 ring-1 ring-amber-400/40"
                                    : "bg-rose-500/20 text-rose-100 ring-1 ring-rose-400/40"
                              }`}
                            >
                              {record.status}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-3xl bg-white/5 p-6 ring-1 ring-white/5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm text-slate-300">Attendance log</p>
                  <h2 className="text-xl font-semibold text-white">Latest activity</h2>
                </div>
                <div className="flex gap-3">
                  <select
                    value={filters.classId}
                    onChange={(e) => setFilters((prev) => ({ ...prev, classId: e.target.value }))}
                    className="rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none ring-0 focus:border-white/30"
                  >
                    <option value="">All classes</option>
                    {data.classes.map((course) => (
                      <option key={course.id} value={course.id}>
                        {course.name}
                      </option>
                    ))}
                  </select>
                  <input
                    value={filters.search}
                    onChange={(e) => setFilters((prev) => ({ ...prev, search: e.target.value }))}
                    placeholder="Search students"
                    className="w-40 rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none ring-0 focus:border-white/30"
                  />
                </div>
              </div>

              <div className="mt-4 overflow-hidden rounded-2xl border border-white/5">
                <table className="min-w-full divide-y divide-white/10 text-sm">
                  <thead className="bg-white/5 text-left text-xs uppercase tracking-wide text-slate-300">
                    <tr>
                      <th className="px-4 py-3">Student</th>
                      <th className="px-4 py-3">Class</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Time</th>
                      <th className="px-4 py-3">Source</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5 bg-black/30">
                    {filteredRecords.map((record) => {
                      const student = data.students.find((s) => s.id === record.studentId);
                      const course = data.classes.find((c) => c.id === record.classId);
                      return (
                        <tr key={record.id} className="hover:bg-white/5">
                          <td className="px-4 py-3 text-white">{student?.name ?? "Unknown"}</td>
                          <td className="px-4 py-3 text-slate-200">{course?.name ?? "Class"}</td>
                          <td className="px-4 py-3">
                            <span
                              className={`rounded-full px-3 py-1 text-xs font-semibold ${
                                record.status === "Present"
                                  ? "bg-emerald-500/20 text-emerald-100 ring-1 ring-emerald-400/40"
                                  : record.status === "Late"
                                    ? "bg-amber-500/20 text-amber-100 ring-1 ring-amber-400/40"
                                    : "bg-rose-500/20 text-rose-100 ring-1 ring-rose-400/40"
                              }`}
                            >
                              {record.status}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-slate-200">
                            {formatDate(record.timestamp)} • {formatTime(record.timestamp)}
                          </td>
                          <td className="px-4 py-3 text-slate-300">{record.source}</td>
                        </tr>
                      );
                    })}
                    {!filteredRecords.length && (
                      <tr>
                        <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                          No activity yet for this view
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="space-y-6">
            <div className="rounded-3xl bg-white/5 p-6 ring-1 ring-white/5">
              <p className="text-sm text-slate-300">Setup</p>
              <h2 className="text-xl font-semibold text-white">Classes & enrollment</h2>
              <div className="mt-4 space-y-4">
                <div className="rounded-2xl bg-black/30 p-4 ring-1 ring-white/10">
                  <p className="text-sm font-semibold text-white">Create a class</p>
                  <div className="mt-3 grid gap-3">
                    <input
                      value={classForm.name}
                      onChange={(e) => setClassForm((prev) => ({ ...prev, name: e.target.value }))}
                      placeholder="Class name"
                      className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-white/30"
                    />
                    <div className="grid grid-cols-2 gap-3">
                      <input
                        value={classForm.grade}
                        onChange={(e) => setClassForm((prev) => ({ ...prev, grade: e.target.value }))}
                        placeholder="Grade"
                        className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-white/30"
                      />
                      <input
                        value={classForm.schedule}
                        onChange={(e) => setClassForm((prev) => ({ ...prev, schedule: e.target.value }))}
                        placeholder="Time block"
                        className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-white/30"
                      />
                    </div>
                    <input
                      value={classForm.teacher}
                      onChange={(e) => setClassForm((prev) => ({ ...prev, teacher: e.target.value }))}
                      placeholder="Lead teacher"
                      className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-white/30"
                    />
                    <button
                      onClick={handleAddClass}
                      className="w-full rounded-xl bg-white px-4 py-2 text-sm font-semibold text-black transition hover:bg-slate-100"
                    >
                      Add class
                    </button>
                  </div>
                </div>

                <div className="rounded-2xl bg-black/30 p-4 ring-1 ring-white/10">
                  <p className="text-sm font-semibold text-white">Enroll a student</p>
                  <div className="mt-3 grid gap-3">
                    <input
                      value={studentForm.name}
                      onChange={(e) => setStudentForm((prev) => ({ ...prev, name: e.target.value }))}
                      placeholder="Student name"
                      className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-white/30"
                    />
                    <input
                      value={studentForm.guardian}
                      onChange={(e) => setStudentForm((prev) => ({ ...prev, guardian: e.target.value }))}
                      placeholder="Guardian contact"
                      className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-white/30"
                    />
                    <select
                      value={studentForm.classId}
                      onChange={(e) => setStudentForm((prev) => ({ ...prev, classId: e.target.value }))}
                      className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none ring-0 focus:border-white/30"
                    >
                      {data.classes.map((course) => (
                        <option key={course.id} value={course.id}>
                          {course.name}
                        </option>
                      ))}
                    </select>
                    <button
                      onClick={handleAddStudent}
                      className="w-full rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-black transition hover:bg-emerald-400"
                    >
                      Add student
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-3xl bg-white/5 p-6 ring-1 ring-white/5">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-slate-300">Roster</p>
                  <h2 className="text-xl font-semibold text-white">QR ready IDs</h2>
                </div>
                <span className="rounded-full bg-white/10 px-3 py-1 text-xs text-slate-200 ring-1 ring-white/10">
                  {filteredStudents.length} shown
                </span>
              </div>
              <div className="mt-4 grid grid-cols-1 gap-3">
                {filteredStudents.slice(0, 6).map((student) => {
                  const course = data.classes.find((c) => c.id === student.classId);
                  return (
                    <div
                      key={student.id}
                      className="grid grid-cols-[auto_1fr_auto] items-center gap-4 rounded-2xl bg-black/30 p-4 ring-1 ring-white/10"
                    >
                      <div className="rounded-xl bg-white p-2 text-black">
                        <QRCode value={student.qrPayload} size={76} />
                      </div>
                      <div className="space-y-1">
                        <p className="text-sm font-semibold text-white">{student.name}</p>
                        <p className="text-xs text-slate-300">{course?.name ?? "Class"}</p>
                        <p className="text-xs text-slate-400">{student.guardian}</p>
                      </div>
                      <button
                        onClick={() => handleScan(student.qrPayload)}
                        className="rounded-xl border border-white/10 px-3 py-2 text-xs font-semibold text-white transition hover:border-white/40"
                      >
                        Simulate scan
                      </button>
                    </div>
                  );
                })}
                {filteredStudents.length > 6 && (
                  <p className="text-center text-xs text-slate-400">
                    Showing 6 of {filteredStudents.length}. Narrow filters to focus a class.
                  </p>
                )}
                {!filteredStudents.length && (
                  <p className="text-center text-sm text-slate-300">No students match this filter.</p>
                )}
              </div>
            </div>
          </div>
        </div>
        </div>
      </main>
  );
}

function StatCard({ label, value, accent }: { label: string; value: string; accent: string }) {
  return (
    <div className="overflow-hidden rounded-2xl bg-white/5 p-4 ring-1 ring-white/10">
      <div className={`mb-3 h-1 w-full rounded-full bg-gradient-to-r ${accent}`} />
      <p className="text-sm text-slate-300">{label}</p>
      <p className="text-2xl font-semibold text-white">{value}</p>
    </div>
  );
}

function ZXingScanner({
  active,
  onDecode,
  onError,
}: {
  active: boolean;
  onDecode: (text: string) => void;
  onError: (message: string) => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const readerRef = useRef<BrowserQRCodeReader | null>(null);

  useEffect(() => {
    if (!active || !videoRef.current) {
      if (readerRef.current) {
        const stream = videoRef.current?.srcObject as MediaStream | null | undefined;
        stream?.getTracks().forEach((track) => track.stop());
        videoRef.current?.removeAttribute("srcObject");
        (readerRef.current as unknown as { stopAsyncDecode?: () => void }).stopAsyncDecode?.();
        (readerRef.current as unknown as { stopContinuousDecode?: () => void }).stopContinuousDecode?.();
        readerRef.current = null;
      }
      return;
    }

    const vid = videoRef.current;
    const reader = new BrowserQRCodeReader();
    readerRef.current = reader;
    let cancelled = false;

    reader
      .decodeFromVideoDevice(undefined, vid, (result, err) => {
        if (cancelled) return;
        if (result) {
          onDecode(result.getText());
        } else if (err && err.name !== "NotFoundException") {
          onError(err.message ?? "Camera error");
        }
      })
      .catch((err) => onError(err?.message ?? "Camera error"));

    return () => {
      cancelled = true;
      if (readerRef.current) {
        const stream = vid?.srcObject as MediaStream | null | undefined;
        stream?.getTracks().forEach((track) => track.stop());
        vid?.removeAttribute("srcObject");
        (readerRef.current as unknown as { stopAsyncDecode?: () => void }).stopAsyncDecode?.();
        (readerRef.current as unknown as { stopContinuousDecode?: () => void }).stopContinuousDecode?.();
        readerRef.current = null;
      }
    };
  }, [active, onDecode, onError]);

  return (
    <video
      ref={videoRef}
      className="h-full w-full object-cover"
      muted
      autoPlay
      playsInline
    />
  );
}
