/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { 
  Bot, 
  Wrench, 
  Sparkles, 
  Camera, 
  CheckCircle, 
  Download, 
  X, 
  Layout, 
  Menu, 
  Undo2, 
  Redo2, 
  ZoomIn, 
  ZoomOut, 
  Maximize, 
  Trash2,
  AlertCircle,
  Wand2,
  ChevronRight
} from 'lucide-react';
import { GoogleGenAI } from '@google/genai';
import html2canvas from 'html2canvas';
import { motion, AnimatePresence } from 'motion/react';

// Configuration
const genAI = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || '' });

interface Node {
  id: string;
  type: 'actor' | 'usecase';
  label: string;
  x: number;
  y: number;
}

interface Edge {
  id: string;
  from: string;
  to: string;
  type: 'association' | 'include' | 'extend';
}

interface ValidationResult {
  grade: string;
  summary: string;
  issues: string[];
  suggestions: string[];
  fixedData?: {
    systemName: string;
    nodes: Node[];
    edges: Edge[];
  };
}

export default function App() {
  // --- STATE: Data ---
  const [nodes, setNodes] = useState<Node[]>([
    { id: 'a1', type: 'actor', label: 'PENGGUNA', x: 200, y: 300 },
    { id: 'u1', type: 'usecase', label: 'LOG MASUK', x: 600, y: 250 },
    { id: 'u2', type: 'usecase', label: 'DAFTAR', x: 600, y: 350 }
  ]);
  const [edges, setEdges] = useState<Edge[]>([
    { id: 'e1', from: 'a1', to: 'u1', type: 'association' }
  ]);
  const [systemName, setSystemName] = useState("SISTEM BARU");

  // --- STATE: Viewport & History ---
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [history, setHistory] = useState<string[]>([]);
  const [historyStep, setHistoryStep] = useState(-1);

  // --- STATE: UI ---
  const [activeTab, setActiveTab] = useState<'AI' | 'MANUAL'>('AI');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState("");
  const [prompt, setPrompt] = useState("");
  const [uploadedImage, setUploadedImage] = useState<string | null>(null);
  const [draggedNode, setDraggedNode] = useState<{ id: string; offX: number; offY: number } | null>(null);
  const [isPanning, setIsPanning] = useState(false);
  const [lastMousePos, setLastMousePos] = useState({ x: 0, y: 0 });
  const [validationResult, setValidationResult] = useState<ValidationResult | null>(null);
  
  // --- MANUAL TOOLS STATE ---
  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const [relType, setRelType] = useState<'association' | 'include' | 'extend'>('association');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);

  const [showGuide, setShowGuide] = useState(false);

  const [hoveredEdge, setHoveredEdge] = useState<string | null>(null);

  const getRelationExplanation = (type: string) => {
    if (type === 'include') return "INCLUDE: Fungsi ini WAJIB dijalankan setiap kali Use Case utama dipanggil. Ia adalah sebahagian daripada aliran kerja asas.";
    if (type === 'extend') return "EXTEND: Fungsi ini adalah PILIHAN atau tambahan. Ia hanya dijalankan dalam keadaan tertentu atau syarat khas.";
    return "";
  };

  // --- HISTORY MANAGER ---
  const saveToHistory = (newNodes?: Node[], newEdges?: Edge[], newName?: string) => {
    const state = {
      nodes: newNodes || nodes,
      edges: newEdges || edges,
      systemName: newName || systemName
    };
    const newStateStr = JSON.stringify(state);
    
    // Only save if different from last step to avoid duplicates
    if (history[historyStep] === newStateStr) return;

    const newHistory = history.slice(0, historyStep + 1);
    newHistory.push(newStateStr);
    if (newHistory.length > 50) newHistory.shift();
    
    setHistory(newHistory);
    setHistoryStep(newHistory.length - 1);
  };

  useEffect(() => {
    if (history.length === 0) {
      saveToHistory();
    }
  }, []);

  const undo = () => {
    if (historyStep > 0) {
      const prev = JSON.parse(history[historyStep - 1]);
      setNodes(prev.nodes);
      setEdges(prev.edges);
      setSystemName(prev.systemName);
      setHistoryStep(historyStep - 1);
    }
  };

  const redo = () => {
    if (historyStep < history.length - 1) {
      const next = JSON.parse(history[historyStep + 1]);
      setNodes(next.nodes);
      setEdges(next.edges);
      setSystemName(next.systemName);
      setHistoryStep(historyStep + 1);
    }
  };

  const updateDataList = (newNodes?: Node[], newEdges?: Edge[], newName?: string) => {
    // Ensure all received nodes have IDs
    const updatedNodes = (newNodes || nodes).map((n, idx) => ({
      ...n,
      id: n.id || `n-${idx}-${Date.now()}`
    }));

    // Ensure all received edges have IDs
    const updatedEdges = (newEdges || edges).map((e, idx) => ({
      ...e,
      id: e.id || `e-${idx}-${Date.now()}`
    }));

    const updatedName = newName || systemName;

    setNodes(updatedNodes);
    setEdges(updatedEdges);
    setSystemName(updatedName);
    saveToHistory(updatedNodes, updatedEdges, updatedName);
  };

  const clearAll = () => {
    if (window.confirm("Adakah anda pasti ingin memadam SEMUA elemen?")) {
      updateDataList([], [], "SISTEM BARU");
    }
  };

  // --- GEMINI AI IMPLEMENTATION ---
  const callAI = async (textPrompt: string, imageBase64?: string) => {
    setLoading(true);
    try {
      const promptParts: any[] = [{ text: textPrompt }];
      if (imageBase64) {
        promptParts.push({
          inlineData: {
            data: imageBase64,
            mimeType: "image/jpeg"
          }
        });
      }

      // Updated for @google/genai SDK pattern
      const response = await genAI.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: promptParts
      });

      return response.text || null;
    } catch (e) {
      console.error(e);
      alert("Ralat AI: " + (e instanceof Error ? e.message : "Tidak dapat menyambung ke pelayan AI"));
      return null;
    } finally {
      setLoading(false);
    }
  };

  const handleChatToDiagram = async () => {
    if (!prompt.trim()) return;
    setLoadingMessage("Menganalisis permintaan anda...");
    const sysPrompt = `Jana Use Case Diagram JSON dari input pengguna.
    SYARAT SUSUN ATUR (PENTING):
    1. Aktor mesti berada di kiri (x: 100-250).
    2. Use Case mesti berada di tengah dalam kotak sistem (x: 600-900).
    3. Jarak menegak (y) antara Use Case mestilah sekurang-kurangnya 120 unit supaya tidak bertindih.
    4. Pastikan relasi (include/extend) diletakkan dengan betul.
    
    Format: { "systemName": "string", "nodes": [{"id":"string","type":"actor|usecase","label":"string","x":int,"y":int}], "edges": [{"from":"id","to":"id","type":"association|include|extend"}] }
    Return raw JSON sahaja, tiada markdown.`;
    
    const res = await callAI(sysPrompt + "\nInput: " + prompt);
    if (res) processAIResult(res);
  };

  const handleScan = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onloadend = async () => {
      const base64Data = reader.result as string;
      setUploadedImage(base64Data);
      const base64 = base64Data.split(',')[1];
      
      setLoadingMessage("Membaca lakaran imej...");
      const visionPrompt = `Analisis lakaran Use Case Diagram dalam gambar ini. 
      TUGASAN:
      1. Tukar lakaran kepada format JSON yang kemas.
      2. Berikan analisis ringkas: Adakah lakaran ini betul mengikut standard UML? Jika tidak, jelaskan kenapa.
      3. Sediakan "fixedData" yang merupakan versi digital yang diperbetulkan dengan susun atur yang sistematik.
      
      SYARAT SUSUN ATUR SISTEMATIK:
      - Aktor di sebelah kiri (x: 150).
      - Use Cases di sebelah tengah/kanan (x: 750).
      - Jarak menegak (y) antara setiap use case mestilah luas (min 130 unit) supaya garisan relasi (<<include>>, <<extend>>) tidak bertindih dan labelnya boleh dibaca dengan jelas.
      
      Format JSON Jawapan:
      {
        "grade": "A-F",
        "analysis": "Penjelasan kualiti lakaran dalam Bahasa Melayu",
        "isCorrect": true/false,
        "systemName": "Nama Sistem",
        "nodes": [{"id":"string","type":"actor|usecase","label":"string","x":int,"y":int}],
        "edges": [{"from":"id","to":"id","type":"association|include|extend"}],
        "fixedData": { "systemName": "...", "nodes": [...], "edges": [...] }
      }
      Return JSON sahaja.`;

      const res = await callAI(visionPrompt, base64);
      if (res) {
        setLoadingMessage("Menyusun atur semula data imej...");
        try {
          const cleanedText = res.replace(/```json|```/g, '').trim();
          const json = JSON.parse(cleanedText);
          
          if (json.nodes) {
            updateDataList(json.nodes, json.edges, json.systemName);
          }
          
          if (json.analysis) {
            setValidationResult({
              grade: json.grade || "B",
              summary: json.analysis,
              issues: json.isCorrect ? [] : ["Lakaran dikesan mempunyai beberapa ralat standard."],
              suggestions: ["Gunakan 'Fixed Data' untuk melihat versi yang betul."],
              fixedData: json.fixedData
            });
          }
        } catch (err) {
          console.error(err);
          alert("Gagal memproses imej. Sila pastikan lakaran jelas.");
        }
      }
    };
    reader.readAsDataURL(file);
  };

  const processAIResult = (text: string) => {
    try {
      const cleanedText = text.replace(/```json|```/g, '').trim();
      const json = JSON.parse(cleanedText);
      if (json.nodes) {
        updateDataList(json.nodes, json.edges, json.systemName);
        setPrompt("");
      }
    } catch (e) {
      console.error(e);
      alert("Format AI tidak sah. Sila cuba lagi.");
    }
  };

  const handleValidation = async () => {
    const current = JSON.stringify({ systemName, nodes, edges });
    setLoadingMessage("Menjalankan audit keselamatan UML...");
    const validationPrompt = `You are a Strict UML Validator. Analyze this Use Case Diagram JSON.
    CRITICAL RULES:
    1. Actors MUST be on the LEFT side (x coordinate < 350).
    2. Use Cases MUST be on the RIGHT side (x coordinate > 450).
    3. Association lines must connect valid IDs.
    TASK:
    1. Give grade (A if perfect, B-F if rules broken).
    2. List issues in Malay.
    3. List suggestions in Malay.
    4. MANDATORY: Provide a "fixedData" object if there are major layout issues. In this fixedData, REARRANGE the nodes so Actors are at x:150-250 and Use Cases are at x:600-700.
    Return JSON only: { "grade": "X", "summary": "...", "issues": [], "suggestions": [], "fixedData": { "systemName": "...", "nodes": [...], "edges": [...] } }`;
    
    const res = await callAI(validationPrompt + "\nData: " + current);
    if (res) {
      try {
        const cleanedText = res.replace(/```json|```/g, '').trim();
        setValidationResult(JSON.parse(cleanedText));
      } catch (e) { 
        console.error(e);
        alert("Ralat memproses hasil validasi"); 
      }
    }
  };

  const applyAutoFix = () => {
    if (validationResult?.fixedData) {
      updateDataList(
        validationResult.fixedData.nodes, 
        validationResult.fixedData.edges, 
        validationResult.fixedData.systemName
      );
      setValidationResult(null);
    }
  };

  // --- CANVAS INTERACTIONS ---
  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button === 1 || (e.button === 0 && e.target === canvasRef.current)) {
      setIsPanning(true);
      setLastMousePos({ x: e.clientX, y: e.clientY });
    }
  };

  const handleNodeDragStart = (e: React.MouseEvent, node: Node) => {
    e.stopPropagation();
    setDraggedNode({ 
      id: node.id, 
      offX: e.clientX - node.x * zoom - pan.x, 
      offY: e.clientY - node.y * zoom - pan.y 
    });
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (isPanning) {
      const dx = e.clientX - lastMousePos.x;
      const dy = e.clientY - lastMousePos.y;
      setPan(p => ({ x: p.x + dx, y: p.y + dy }));
      setLastMousePos({ x: e.clientX, y: e.clientY });
    } else if (draggedNode) {
      const newX = (e.clientX - draggedNode.offX - pan.x) / zoom;
      const newY = (e.clientY - draggedNode.offY - pan.y) / zoom;
      setNodes(nodes.map(n => n.id === draggedNode.id ? { ...n, x: newX, y: newY } : n));
    }
  };

  const handleMouseUp = () => {
    if (draggedNode) {
      saveToHistory(nodes, edges, systemName);
      setDraggedNode(null);
    }
    setIsPanning(false);
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const delta = e.deltaY * -0.001;
      setZoom(z => Math.max(0.2, Math.min(3, z + delta)));
    }
  };

  // --- MANUAL TOOLS LOGIC ---
  const addNode = (type: 'actor' | 'usecase') => {
    const id = type[0] + Date.now();
    const x = type === 'actor' ? 200 : 800; // Increased distance
    const y = 200 + nodes.filter(n => n.type === type).length * 120; // Spread vertically
    updateDataList([...nodes, { id, type, label: type.toUpperCase(), x, y }], edges, systemName);
  };

  const addConnection = () => {
    if (!fromId || !toId || fromId === toId) return;
    updateDataList(nodes, [...edges, { id: 'e'+Date.now(), from: fromId, to: toId, type: relType }], systemName);
    setFromId(''); 
    setToId('');
  };

  const deleteNode = (id: string) => {
    updateDataList(
      nodes.filter(n => n.id !== id),
      edges.filter(e => e.from !== id && e.to !== id),
      systemName
    );
  };

  const deleteEdge = (id: string) => {
    updateDataList(nodes, edges.filter(e => e.id !== id), systemName);
  };

  // --- RENDER HELPERS ---
  const boundary = useMemo(() => {
    const cases = nodes.filter(n => n.type === 'usecase');
    if (cases.length === 0) return null;
    const xs = cases.map(n => n.x);
    const ys = cases.map(n => n.y);
    return { 
      minX: Math.min(...xs) - 50, 
      minY: Math.min(...ys) - 60, 
      maxX: Math.max(...xs) + 160, 
      maxY: Math.max(...ys) + 60 
    };
  }, [nodes]);

  const Stickman = ({ className = "" }: { className?: string }) => (
    <svg viewBox="0 0 24 48" className={`w-8 h-12 ${className}`} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="8" r="5" />
      <path d="M12 13v15M5 18h14M8 38l4-10 4 10" />
    </svg>
  );

  return (
    <div 
      className="flex h-screen w-full bg-slate-50 text-slate-800 overflow-hidden" 
      onMouseMove={handleMouseMove} 
      onMouseUp={handleMouseUp}
      onWheel={handleWheel}
    >
      
      {/* SIDEBAR */}
      <motion.aside 
        initial={false}
        animate={{ x: sidebarOpen || window.innerWidth >= 768 ? 0 : -320 }}
        className="fixed inset-y-0 left-0 z-50 w-80 bg-white border-r border-slate-200 shadow-2xl md:relative md:translate-x-0 md:shadow-none flex flex-col"
      >
        <div className="p-5 border-b flex items-center justify-between bg-white">
          <h1 className="font-black text-xl text-indigo-700 tracking-tight flex items-center gap-2">
            <Layout className="w-6 h-6 text-indigo-600" /> EasyUC
          </h1>
          <button onClick={() => setSidebarOpen(false)} className="md:hidden p-2 text-slate-400 hover:text-slate-600">
            <X className="w-6 h-6" />
          </button>
        </div>

        {/* TABS */}
        <div className="flex p-2 gap-2 bg-slate-100 mx-4 mt-4 rounded-xl border border-slate-200">
          <button 
            onClick={() => setActiveTab('AI')} 
            className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-2 ${activeTab === 'AI' ? 'bg-indigo-600 text-white shadow-lg' : 'text-slate-500 hover:bg-slate-200'}`}
          >
            <Bot className="w-3.5 h-3.5" /> AI PINTAR
          </button>
          <button 
            onClick={() => setActiveTab('MANUAL')} 
            className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-2 ${activeTab === 'MANUAL' ? 'bg-indigo-600 text-white shadow-lg' : 'text-slate-500 hover:bg-slate-200'}`}
          >
            <Wrench className="w-3.5 h-3.5" /> MANUAL
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-6">
          
          {activeTab === 'AI' ? (
            <AnimatePresence mode="wait">
              <motion.div 
                key="ai-tab"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className="space-y-4"
              >
                <div className="bg-indigo-50 p-4 rounded-2xl border border-indigo-100 shadow-sm">
                  <label className="text-[10px] font-black text-indigo-400 uppercase mb-2 block tracking-wider">Tanya AI</label>
                  <textarea 
                    value={prompt} 
                    onChange={e => setPrompt(e.target.value)} 
                    placeholder="Contoh: Sistem Perpustakaan, Pelajar boleh pinjam buku, Pustakawan urus stok..." 
                    className="w-full p-3 text-xs rounded-xl border border-indigo-200 h-24 resize-none mb-3 focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
                  />
                  <button 
                    onClick={handleChatToDiagram} 
                    disabled={loading} 
                    className="w-full py-3 bg-indigo-600 text-white rounded-xl font-bold text-xs shadow-md hover:bg-indigo-700 disabled:opacity-50 transition-all flex items-center justify-center gap-2"
                  >
                    {loading ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> : <Sparkles className="w-4 h-4" />} 
                    JANA DIAGRAM
                  </button>
                </div>

                <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
                  <label className="text-[10px] font-black text-slate-400 uppercase mb-2 block tracking-wider">Imbas Lakaran (Vision AI)</label>
                  
                  {uploadedImage && (
                    <div className="mb-4 relative group">
                      <img src={uploadedImage} alt="Uploaded sketch" className="w-full h-40 object-cover rounded-xl border border-slate-100 shadow-inner" />
                      <button 
                        onClick={() => setUploadedImage(null)}
                        className="absolute top-2 right-2 bg-white/90 p-1.5 rounded-full shadow-lg opacity-0 group-hover:opacity-100 transition-opacity"
                      >
                        <X className="w-4 h-4 text-rose-500" />
                      </button>
                      <div className="absolute bottom-2 left-2 bg-indigo-600/90 px-2 py-1 rounded-lg text-[8px] text-white font-bold backdrop-blur-sm">
                        GAMBAR DIKEMUKAKAN
                      </div>
                    </div>
                  )}

                  <input 
                    type="file" 
                    ref={fileInputRef} 
                    onChange={handleScan} 
                    className="hidden" 
                    accept="image/*" 
                  />
                  <button 
                    onClick={() => fileInputRef.current?.click()} 
                    className={`w-full py-6 border-2 border-dashed rounded-xl transition-all flex flex-col items-center gap-2 ${uploadedImage ? 'border-indigo-200 bg-slate-50 text-indigo-400' : 'border-slate-300 text-slate-400 hover:border-indigo-400 hover:bg-slate-50 hover:text-indigo-600'}`}
                  >
                    <Camera className="w-8 h-8" />
                    <span className="text-[10px] font-bold">{uploadedImage ? 'GANTI GAMBAR' : 'Muat Naik Gambar Sketch'}</span>
                  </button>
                </div>
              </motion.div>
            </AnimatePresence>
          ) : (
            <AnimatePresence mode="wait">
              <motion.div 
                key="manual-tab"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className="space-y-5"
              >
                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-1.5 ml-1">Nama Sistem</label>
                  <input 
                    value={systemName} 
                    onChange={e => updateDataList(undefined, undefined, e.target.value)} 
                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500" 
                  />
                </div>

                <div className="grid grid-cols-2 gap-3 h-24">
                  <button 
                    onClick={() => addNode('actor')} 
                    className="h-full bg-white border border-slate-200 rounded-xl shadow-sm hover:shadow-md hover:border-indigo-300 transition-all flex flex-col items-center justify-center gap-2 group p-2"
                  >
                    <Stickman className="w-6 h-6 text-slate-700 group-hover:text-indigo-600" /> 
                    <span className="text-[10px] font-bold text-slate-500 uppercase">Actor</span>
                  </button>
                  <button 
                    onClick={() => addNode('usecase')} 
                    className="h-full bg-white border border-slate-200 rounded-xl shadow-sm hover:shadow-md hover:border-indigo-300 transition-all flex flex-col items-center justify-center gap-2 group p-2"
                  >
                    <div className="w-10 h-6 border-2 border-slate-700 rounded-full group-hover:border-indigo-600"></div> 
                    <span className="text-[10px] font-bold text-slate-500 uppercase">Use Case</span>
                  </button>
                </div>

                <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-3">
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-1">Sambung Garisan</label>
                  <div className="space-y-2">
                    <select 
                      value={fromId} 
                      onChange={e => setFromId(e.target.value)} 
                      className="w-full p-2 text-xs border border-slate-200 rounded-lg bg-white"
                    >
                      <option value="">-- DARI --</option>
                      {nodes.map(n => <option key={n.id} value={n.id}>{n.label}</option>)}
                    </select>
                    <div className="flex justify-center flex-col items-center">
                      <ChevronRight className="w-4 h-4 text-slate-300 rotate-90" />
                    </div>
                    <select 
                      value={toId} 
                      onChange={e => setToId(e.target.value)} 
                      className="w-full p-2 text-xs border border-slate-200 rounded-lg bg-white"
                    >
                      <option value="">-- KE --</option>
                      {nodes.map(n => <option key={n.id} value={n.id}>{n.label}</option>)}
                    </select>
                  </div>
                  
                  <div className="pt-2 border-t border-slate-200 mt-2">
                    <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1.5">Jenis Relasi</label>
                    <select 
                      value={relType} 
                      onChange={e => setRelType(e.target.value as any)} 
                      className="w-full p-2 text-xs border border-slate-200 rounded-lg bg-white font-bold"
                    >
                      <option value="association">ASSOCIATION</option>
                      <option value="include">&lt;&lt;INCLUDE&gt;&gt;</option>
                      <option value="extend">&lt;&lt;EXTEND&gt;&gt;</option>
                    </select>
                  </div>

                  <button 
                    onClick={addConnection} 
                    className="w-full py-2.5 bg-slate-800 text-white text-xs font-bold rounded-xl mt-2 hover:bg-slate-900 transition-colors shadow-sm"
                  >
                    SAMBUNG SEKARANG
                  </button>
                </div>
              </motion.div>
            </AnimatePresence>
          )}
        </div>

        <div className="p-4 border-t border-slate-200 bg-white space-y-2">
          <button 
            onClick={() => setShowGuide(true)}
            className="w-full py-3 bg-slate-100 text-slate-700 rounded-xl font-bold text-xs hover:bg-slate-200 transition-all flex items-center justify-center gap-2 mb-2"
          >
            <AlertCircle className="w-4 h-4 text-indigo-500" /> PANDUAN PENGGUNA
          </button>
          <button 
            onClick={handleValidation} 
            disabled={loading}
            className="w-full py-3 bg-emerald-500 text-white rounded-xl font-bold text-xs shadow-md hover:bg-emerald-600 transition-all flex items-center justify-center gap-2"
          >
            <CheckCircle className="w-4 h-4" /> SEMAK & VALIDASI AI
          </button>
          <button 
            onClick={() => {
              const el = document.getElementById('canvas-export');
              if (el) {
                html2canvas(el, { backgroundColor: '#f8fafc', scale: 2 }).then(cv => {
                  const a = document.createElement('a'); 
                  a.download = `${systemName.toLowerCase().replace(/\s+/g, '_')}_diagram.png`; 
                  a.href = cv.toDataURL(); 
                  a.click();
                });
              }
            }} 
            className="w-full py-3 bg-white border border-slate-300 text-slate-700 rounded-xl font-bold text-xs hover:bg-slate-50 transition-all flex items-center justify-center gap-2"
          >
            <Download className="w-4 h-4" /> EKSPORT PNG
          </button>
        </div>
      </motion.aside>

      {/* MAIN VIEWPORT */}
      <main 
        className="flex-1 relative overflow-hidden h-full select-none" 
        onMouseDown={handleMouseDown}
      >
        
        {/* MOBILE MENU BUTTON */}
        <button 
          onClick={() => setSidebarOpen(true)} 
          className="absolute top-4 left-4 p-3 bg-white shadow-xl rounded-xl md:hidden z-20 border border-slate-100"
        >
          <Menu className="w-6 h-6 text-indigo-600" />
        </button>

        {/* CANVAS LAYERS */}
        <div 
          ref={canvasRef}
          id="canvas-export"
          className="w-full h-full bg-[radial-gradient(#e2e8f0_1px,transparent_1px)] bg-[size:24px_24px] pointer-events-auto"
          style={{ 
            cursor: isPanning ? 'grabbing' : 'crosshair',
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: '0 0'
          }}
        >
          {/* System Boundary */}
          {boundary && (
            <div 
              className="absolute border-[3px] border-dashed border-slate-300 bg-white/40 rounded-3xl pointer-events-none transition-all duration-300"
              style={{ 
                left: boundary.minX, 
                top: boundary.minY, 
                width: boundary.maxX - boundary.minX, 
                height: boundary.maxY - boundary.minY 
              }}
            >
              <div className="absolute -top-16 left-1/2 -translate-x-1/2 w-max max-w-[80vw] text-center font-black text-2xl text-slate-400 uppercase tracking-[0.3em] px-6 py-2 bg-slate-50/80 backdrop-blur-sm rounded-xl">
                {systemName}
              </div>
            </div>
          )}

          {/* Connections SVG Layer */}
          <svg className="absolute top-0 left-0 w-[5000px] h-[5000px] pointer-events-none overflow-visible">
            <defs>
              <marker id="arrow" markerWidth="10" markerHeight="10" refX="18" refY="3" orient="auto" markerUnits="strokeWidth">
                <path d="M0,0 L0,6 L9,3 z" fill="#334155" />
              </marker>
            </defs>
            <g key="edges-layer">
              {edges.map((edge, idx) => {
                const fromNode = nodes.find(n => n.id === edge.from);
                const toNode = nodes.find(n => n.id === edge.to);
                if(!fromNode || !toNode) return null;
                
                const fx = fromNode.x + (fromNode.type === 'actor' ? 64 : 90); 
                const fy = fromNode.y + (fromNode.type === 'actor' ? 30 : 45);
                const tx = toNode.x + (toNode.type === 'actor' ? 64 : 90); 
                const ty = toNode.y + (toNode.type === 'actor' ? 30 : 45);
                
                const midX = (fx + tx) / 2;
                const midY = (fy + ty) / 2;

                return (
                  <motion.g 
                    key={edge.id || `edge-${idx}`}
                    initial={{ opacity: 0 }} 
                    animate={{ opacity: 1 }}
                    onMouseEnter={() => setHoveredEdge(edge.id)}
                    onMouseLeave={() => setHoveredEdge(null)}
                    className="cursor-help"
                  >
                  <line 
                    x1={fx} y1={fy} x2={tx} y2={ty} 
                    stroke={hoveredEdge === edge.id ? "#6366f1" : "#334155"} 
                    strokeWidth={hoveredEdge === edge.id ? "4" : "2.5"} 
                    strokeDasharray={edge.type !== 'association' ? "6,6" : "0"} 
                    markerEnd={edge.type !== 'association' ? "url(#arrow)" : ""} 
                    className="transition-all"
                  />
                  {edge.type !== 'association' && (
                    <g transform={`translate(${midX}, ${midY})`}>
                      <rect x="-40" y="-12" width="80" height="20" rx="4" fill="white" stroke={hoveredEdge === edge.id ? "#6366f1" : "#e2e8f0"} strokeWidth="1" />
                      <text textAnchor="middle" y="2" className={`text-[10px] font-black uppercase ${hoveredEdge === edge.id ? 'fill-indigo-600' : 'fill-slate-500'}`}>
                        {edge.type}
                      </text>
                    </g>
                  )}
                  
                  {/* UML Tooltip */}
                  {hoveredEdge === edge.id && edge.type !== 'association' && (
                    <foreignObject x={midX + 40} y={midY - 60} width="200" height="120" className="pointer-events-none z-50">
                      <div className="bg-slate-900/95 text-white p-3 rounded-lg text-[10px] leading-relaxed shadow-2xl backdrop-blur-md border border-white/20 animate-in fade-in zoom-in duration-200">
                        <div className="font-black text-indigo-400 mb-1 tracking-tighter uppercase border-b border-white/10 pb-1">Kamus UML</div>
                        {getRelationExplanation(edge.type)}
                      </div>
                    </foreignObject>
                  )}

                  {/* Delete Button on Line */}
                  <foreignObject x={midX - 10} y={midY + 12} width="20" height="20" className="pointer-events-auto">
                    <button 
                      onClick={() => deleteEdge(edge.id)} 
                      className="w-5 h-5 bg-white border border-slate-300 text-slate-400 hover:text-red-500 hover:border-red-500 rounded-full flex items-center justify-center text-[10px] shadow-sm transition-colors"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </foreignObject>
                </motion.g>
              );
            })}
          </g>
        </svg>

          {/* Nodes Layer */}
          {nodes.map(node => (
            <motion.div 
              key={node.id} 
              initial={{ scale: 0.8, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className={`absolute cursor-grab active:cursor-grabbing group ${node.type === 'actor' ? 'w-32 flex flex-col items-center py-2' : 'w-[180px] h-[90px] rounded-[50%] bg-white border-[3px] border-slate-900 flex items-center justify-center shadow-[6px_6px_0px_rgba(15,23,42,0.1)]'}`}
              style={{ left: node.x, top: node.y }}
              onMouseDown={(e) => handleNodeDragStart(e, node)}
            >
              {node.type === 'actor' && <Stickman className="text-slate-900 mb-1 pointer-events-none" />}
              
              <div className="w-full flex justify-center px-1">
                <textarea 
                  rows={node.type === 'actor' ? 1 : 2}
                  value={node.label} 
                  onChange={e => {
                    const val = e.target.value.toUpperCase();
                    setNodes(nodes.map(n => n.id === node.id ? { ...n, label: val } : n));
                  }}
                  onBlur={() => saveToHistory()}
                  className={`bg-transparent text-[11px] font-black text-center w-full outline-none text-slate-800 uppercase pointer-events-auto resize-none block ${node.type === 'usecase' ? 'mt-1 mb-1 overflow-hidden' : 'overflow-visible h-auto leading-tight'}`} 
                />
              </div>

              {/* Node Mini Controls */}
              <button 
                onClick={(e) => { e.stopPropagation(); deleteNode(node.id); }} 
                className="absolute -top-3 -right-3 w-7 h-7 bg-white border-2 border-slate-200 text-slate-400 hover:text-red-500 hover:border-red-500 rounded-full shadow-lg opacity-0 group-hover:opacity-100 transition-all flex items-center justify-center pointer-events-auto z-10"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          ))}
        </div>

        {/* FLOATING CONTROL DOCK */}
        <div className="absolute bottom-8 left-1/2 transform -translate-x-1/2 bg-white border border-slate-200 shadow-2xl rounded-2xl flex items-center gap-1 p-1 z-40">
          <div className="flex items-center px-2 mr-1">
            <button 
              onClick={undo} 
              disabled={historyStep <= 0} 
              className="p-2.5 text-slate-600 hover:bg-slate-50 disabled:opacity-30 rounded-xl transition-all"
              title="Undur (Undo)"
            >
              <Undo2 className="w-5 h-5" />
            </button>
            <button 
              onClick={redo} 
              disabled={historyStep >= history.length - 1} 
              className="p-2.5 text-slate-600 hover:bg-slate-50 disabled:opacity-30 rounded-xl transition-all"
              title="Majukan (Redo)"
            >
              <Redo2 className="w-5 h-5" />
            </button>
          </div>
          
          <div className="w-px h-6 bg-slate-200"></div>

          <div className="flex items-center gap-1 px-2">
            <button onClick={() => setZoom(z => Math.max(0.2, z - 0.1))} className="p-2.5 text-slate-600 hover:bg-slate-50 rounded-xl"><ZoomOut className="w-5 h-5" /></button>
            <span className="text-xs font-black w-14 text-center tabular-nums text-indigo-600">{Math.round(zoom * 100)}%</span>
            <button onClick={() => setZoom(z => Math.min(3, z + 0.1))} className="p-2.5 text-slate-600 hover:bg-slate-50 rounded-xl"><ZoomIn className="w-5 h-5" /></button>
          </div>
          
          <div className="w-px h-6 bg-slate-200"></div>
          
          <button 
            onClick={() => { setZoom(1); setPan({x: 50, y: 50}); }} 
            className="p-2.5 text-emerald-600 hover:bg-emerald-50 rounded-xl mx-1"
            title="Suaikan Pandangan"
          >
            <Maximize className="w-5 h-5" />
          </button>
          
          <div className="w-px h-6 bg-slate-200"></div>

          <button 
            onClick={clearAll} 
            className="p-2.5 text-rose-500 hover:bg-rose-50 rounded-xl ml-1"
            title="Padam Semua"
          >
            <Trash2 className="w-5 h-5" />
          </button>
        </div>

        {/* STUDENT GUIDE MODAL */}
        <AnimatePresence>
          {showGuide && (
            <motion.div 
              key="guide-overlay"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 backdrop-blur-md p-4"
            >
              <motion.div 
                initial={{ scale: 0.9, y: 20 }}
                animate={{ scale: 1, y: 0 }}
                className="bg-white rounded-[2rem] max-w-2xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[90vh] border border-slate-100"
              >
                <div className="p-6 bg-indigo-600 text-white flex justify-between items-center">
                  <div className="flex items-center gap-3">
                    <AlertCircle className="w-6 h-6" />
                    <div>
                      <h3 className="font-black text-lg uppercase tracking-wider">Panduan EasyUC</h3>
                      <p className="text-[10px] font-medium opacity-80">Sistemmatik Diagram Use Case</p>
                    </div>
                  </div>
                  <button onClick={() => setShowGuide(false)} className="p-2 hover:bg-white/20 rounded-xl">
                    <X className="w-6 h-6" />
                  </button>
                </div>
                
                <div className="p-8 overflow-y-auto space-y-8 flex-1 custom-scrollbar">
                  <section>
                    <h4 className="text-indigo-600 font-black text-xs uppercase mb-4 flex items-center gap-2">
                      <span className="w-6 h-6 rounded-full bg-indigo-100 flex items-center justify-center text-[10px]">1</span>
                      CARA ASAS (MANUAL)
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 ml-8">
                      <div className="p-4 bg-slate-50 rounded-xl border border-slate-200">
                        <p className="text-xs font-bold text-slate-800 mb-1">Tambah Elemen</p>
                        <p className="text-[10px] text-slate-500 leading-relaxed">Klik 'Actor' untuk pengguna sistem dan 'UseCase' untuk fungsi sistem.</p>
                      </div>
                      <div className="p-4 bg-slate-50 rounded-xl border border-slate-200">
                        <p className="text-xs font-bold text-slate-800 mb-1">Sambung Relasi</p>
                        <p className="text-[10px] text-slate-500 leading-relaxed">Pilih elemen DARI dan KE, kemudian pilih jenis relasi (Association/Include/Extend).</p>
                      </div>
                    </div>
                  </section>

                  <section>
                    <h4 className="text-indigo-600 font-black text-xs uppercase mb-4 flex items-center gap-2">
                      <span className="w-6 h-6 rounded-full bg-indigo-100 flex items-center justify-center text-[10px]">2</span>
                      KEHEBATAN AI (PINTAR)
                    </h4>
                    <div className="ml-8 space-y-4">
                      <div className="flex gap-4 items-start p-4 bg-indigo-50 rounded-xl border border-indigo-100">
                        <Sparkles className="w-5 h-5 text-indigo-500 shrink-0" />
                        <div>
                          <p className="text-xs font-bold text-indigo-900 mb-1">Tanya AI (Chat)</p>
                          <p className="text-[10px] text-indigo-700 leading-relaxed">Taip deskripsi sistem anda dalam bahasa mudah. Cth: "Sistem E-Library, ada pelajar pinjam buku, admin urus stok." AI akan bina rajah lengkap untuk anda.</p>
                        </div>
                      </div>
                      <div className="flex gap-4 items-start p-4 bg-blue-50 rounded-xl border border-blue-100">
                        <Camera className="w-5 h-5 text-blue-500 shrink-0" />
                        <div>
                          <p className="text-xs font-bold text-blue-900 mb-1">Imbas Lakaran (Vision)</p>
                          <p className="text-[10px] text-blue-700 leading-relaxed">Ambil gambar lakaran Use Case di kertas, muat naik, dan AI akan menukarnya kepada rajah digital yang boleh diedit!</p>
                        </div>
                      </div>
                    </div>
                  </section>

                  <section>
                    <h4 className="text-emerald-600 font-black text-xs uppercase mb-4 flex items-center gap-2">
                      <span className="w-6 h-6 rounded-full bg-emerald-100 flex items-center justify-center text-[10px]">3</span>
                      VALIDASI & PEMBETULAN
                    </h4>
                    <div className="ml-8 p-5 border-2 border-emerald-100 rounded-2xl bg-emerald-50/30">
                      <p className="text-xs text-slate-700 leading-relaxed">
                        Sentiasa klik butang <span className="font-black text-emerald-600">SEMAK & VALIDASI AI</span>. AI akan memberikan gred (A-F) dan menawarkan <span className="font-bold">Auto-Fix</span> untuk menyusun semula rajah anda mengikut standard industri (Aktor di kiri, Use Case di kanan).
                      </p>
                    </div>
                  </section>
                </div>
                
                <div className="p-6 bg-slate-50 border-t border-slate-200">
                  <button onClick={() => setShowGuide(false)} className="w-full py-3 bg-indigo-600 text-white rounded-xl font-black text-xs shadow-lg hover:bg-indigo-700 transition-all">
                    SAYA FAHAM, MARI MULA!
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* LOADING OVERLAY */}
        <AnimatePresence>
          {loading && (
            <motion.div 
              key="loading-overlay"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-white/80 backdrop-blur-md z-[100] flex flex-col items-center justify-center p-6 text-center animate-in fade-in duration-300"
            >
              <div className="relative mb-6">
                <div className="w-16 h-16 border-4 border-indigo-100 border-t-indigo-600 rounded-full animate-spin"></div>
                <Wand2 className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-6 h-6 text-indigo-600 animate-pulse" />
              </div>
              <h2 className="text-xl font-black text-slate-800 mb-2 tracking-tight uppercase">AI Sedang Bekerja</h2>
              <p className="text-sm text-slate-500 font-medium max-w-xs leading-relaxed italic">
                "{loadingMessage || 'Sila tunggu sebentar, sistem sedang memproses maklumat...'}"
              </p>
              <div className="mt-8 flex gap-2">
                <div className="w-1.5 h-1.5 bg-indigo-600 rounded-full animate-bounce [animation-delay:-0.3s]"></div>
                <div className="w-1.5 h-1.5 bg-indigo-600 rounded-full animate-bounce [animation-delay:-0.15s]"></div>
                <div className="w-1.5 h-1.5 bg-indigo-600 rounded-full animate-bounce"></div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* VALIDATION RESULTS MODAL */}
        <AnimatePresence>
          {validationResult && (
            <motion.div 
              key="validation-modal-overlay"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4"
            >
              <motion.div 
                initial={{ scale: 0.9, y: 20 }}
                animate={{ scale: 1, y: 0 }}
                className="bg-white rounded-[2rem] max-w-lg w-full shadow-2xl overflow-hidden flex flex-col max-h-[85vh] border border-slate-100"
              >
                <div className={`p-6 text-white flex justify-between items-center transition-colors ${
                  validationResult.grade === 'A' ? 'bg-emerald-500' : 
                  ['D', 'E', 'F'].includes(validationResult.grade) ? 'bg-rose-500' : 'bg-amber-500'
                }`}>
                  <div className="flex items-center gap-4">
                    <div className="bg-white/20 w-14 h-14 rounded-2xl flex items-center justify-center text-3xl font-black shadow-inner">
                      {validationResult.grade}
                    </div>
                    <div>
                      <h3 className="font-black text-lg leading-tight uppercase tracking-wide">Laporan Analisis AI</h3>
                      <p className="text-xs font-medium opacity-80">Kualiti Logik UML</p>
                    </div>
                  </div>
                  <button 
                    onClick={() => setValidationResult(null)} 
                    className="p-2 hover:bg-white/20 rounded-xl transition-colors"
                  >
                    <X className="w-6 h-6" />
                  </button>
                </div>

                <div className="p-8 overflow-y-auto space-y-6 flex-1 custom-scrollbar">
                  <p className="text-sm font-semibold text-slate-600 leading-relaxed italic border-l-4 border-slate-100 pl-4">
                    "{validationResult.summary}"
                  </p>
                  
                  {validationResult.issues?.length > 0 && (
                    <div className="bg-rose-50 p-5 rounded-2xl border border-rose-100">
                      <h4 className="text-[10px] font-black text-rose-500 uppercase mb-3 flex items-center gap-2">
                        <AlertCircle className="w-4 h-4" /> ISU DIKENALPASTI
                      </h4>
                      <ul className="space-y-2">
                        {validationResult.issues.map((issue, idx) => (
                          <li key={idx} className="text-xs text-rose-800 flex items-start gap-2">
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-400 mt-1 shrink-0" />
                            {issue}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {validationResult.fixedData && (
                    <div className="bg-indigo-50 p-6 rounded-2xl border border-indigo-100 shadow-sm">
                      <h4 className="text-[10px] font-black text-indigo-500 uppercase mb-3 flex items-center gap-2">
                        <Wand2 className="w-4 h-4" /> AUTO-FIX TERSEDIA
                      </h4>
                      <p className="text-xs text-indigo-800 mb-4 leading-relaxed font-medium">
                        AI telah menjana susun atur yang lebih kemas dan mematuhi standard UML untuk rajah anda.
                      </p>
                      <button 
                        onClick={applyAutoFix} 
                        className="w-full py-3.5 bg-indigo-600 text-white rounded-xl font-black text-xs shadow-lg hover:bg-indigo-700 transition-all active:scale-95"
                      >
                        LAKUKAN PEMBETULAN AUTOMATIK
                      </button>
                    </div>
                  )}
                  
                  {!validationResult.fixedData && validationResult.suggestions?.length > 0 && (
                    <div className="bg-amber-50 p-5 rounded-2xl border border-amber-100">
                      <h4 className="text-[10px] font-black text-amber-600 uppercase mb-3 flex items-center gap-2 uppercase">
                        <Sparkles className="w-4 h-4" /> Cadangan AI
                      </h4>
                      <ul className="space-y-2">
                        {validationResult.suggestions.map((s, idx) => (
                          <li key={idx} className="text-xs text-amber-800 flex items-start gap-2">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 mt-1 shrink-0" />
                            {s}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      <style>{`
        .custom-scrollbar::-webkit-scrollbar { width: 4px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: #e2e8f0; border-radius: 10px; }
        input::selection, textarea::selection { background: #c7d2fe; color: #4338ca; }
        
        .actor-label-container {
          min-width: 100px;
          display: flex;
          justify-content: center;
        }
      `}</style>
    </div>
  );
}
