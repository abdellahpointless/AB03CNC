import React, { useState, useMemo } from 'react';
import { Tool, MachineId, TOOL_CATEGORIES, ToolCategory, MATERIALS, Material } from '../types';
import { IconPlus as Plus, IconTrash as Trash2, IconCheck as Check, IconServer as Server, IconCircleDashed as CircleDashed, IconAlertCircle as AlertCircle, IconRefresh as RefreshCw, IconFileSpreadsheet as FileSpreadsheet, IconSearch as Search, IconDatabase as Database } from '@tabler/icons-react';
import { AnimatePresence } from 'motion/react';
import { useAuth } from '../contexts/AuthContext';
import { ToolExcelImport } from './ToolExcelImport';
import { ToolCatalogDialog, ToolCatalogPicker, useToolCatalog } from './ToolCatalog';
import { nextSlot, slotOf, toolFromCatalog, type CatalogTool } from '../lib/toolCatalog';
import { useSync } from '../contexts/SyncContext';
import { DrillIcon, EndMillIcon, RoughingEndMillIcon, BallNoseIcon, ChamferIcon, CenterDrillIcon, FaceMillIcon, TapIcon, EmptyIcon } from './ToolIcons';
import { useT } from '../i18n';
import { locale, searchFold } from '../i18n/format';

interface ToolDatabaseProps {
  selectedMachine?: MachineId;
  setSelectedMachine?: (val: MachineId) => void;
}

export default function ToolDatabase({ 
  selectedMachine: propSelectedMachine,
  setSelectedMachine: propSetSelectedMachine
}: ToolDatabaseProps) {
  const { t } = useT('tools');
  const { toolbox, toolboxLoaded, connection, saveTool, deleteTool, acknowledgeTool, toolMachines, features } = useSync();
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  // Where the country has a tool database (A034), tools come from it; only admins may still type one by hand.
  const catalogOn = !!features.toolCatalog;
  const { catalog, setCatalog } = useToolCatalog(catalogOn);
  const [showCatalog, setShowCatalog] = useState(false);
  const [byHand, setByHand] = useState(false);
  const [picked, setPicked] = useState<CatalogTool | null>(null);
  const [slot, setSlot] = useState('');
  // Category name in the page language (in English the id itself), and its upper-case form.
  const catName = (c: string) => t(`common:category.${c as ToolCategory}`, { defaultValue: c });
  const catUpper = (c: string) => catName(c).toLocaleUpperCase(locale());
  // Ø and length with two decimals in the page's style: 2.90 / 2,90.
  const mm2 = (v: number) => v.toLocaleString(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const [showImport, setShowImport] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [internalSelectedMachine, setInternalSelectedMachine] = useState<MachineId>('HAAS-1');
  const selectedMachine = propSelectedMachine ?? internalSelectedMachine;
  const setSelectedMachine = propSetSelectedMachine ?? setInternalSelectedMachine;
  // The selected machine of this country (the saved choice may not exist here, e.g. a new country).
  const machine = toolMachines.find((m) => m.id === selectedMachine) ?? null;
  const machineLabel = machine?.name ?? selectedMachine;
  React.useEffect(() => {
    if (!machine && toolMachines.length) setSelectedMachine(toolMachines[0].id);
  }, [machine, toolMachines, setSelectedMachine]);
  const [isAdding, setIsAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const [toolForm, setToolForm] = useState<Partial<Tool>>({
    number: '' as any,
    category: 'foret',
    description: '',
    diameter: '' as any,
    length: '' as any,
  });

  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const toggleMaterial = (mat: Material) => {
    setToolForm(prev => {
      const mats = prev.materials || [];
      if (mats.includes(mat)) {
        return { ...prev, materials: mats.filter(m => m !== mat) };
      }
      return { ...prev, materials: [...mats, mat] };
    });
  };

  const rawTools = toolbox[selectedMachine] || [];
  // Sort from smaller to larger T number
  const toolsForMachine = useMemo(() => {
    return [...rawTools].sort((a, b) => {
      const posA = a.pocket ?? a.number;
      const posB = b.pocket ?? b.number;
      return posA - posB;
    });
  }, [rawTools]);
  const [query, setQuery] = useState('');
  const q = searchFold(query.trim());
  const shown = q
    ? toolsForMachine.filter((tool) =>
        [`t${tool.number}`, tool.description ?? '', tool.category, catName(tool.category), tool.diameter ? String(tool.diameter) : ''].some((s) => searchFold(s).includes(q)),
      )
    : toolsForMachine;

  const generateId = () => crypto.randomUUID().slice(0, 13);

  const freeSlot = nextSlot(toolsForMachine, machine?.pockets);
  const openAdd = () => {
    setIsAdding(true);
    setEditingId(null);
    setExpandedId(null);
    setErrorMsg(null);
    setByHand(false);
    setPicked(null);
    setSlot(freeSlot === null ? '' : String(freeSlot));
    setToolForm({ number: '' as any, pocket: '' as any, category: 'foret', description: '', diameter: '' as any, length: '' as any });
  };

  // The tool picked in the tool database: into the slot typed (a new tool), or in place of the tool clicked.
  const saveFromCatalog = async (into: Tool | null) => {
    if (!picked || isSaving || !machine) return;
    const n = into ? into.number : Number(slot);
    if (!Number.isInteger(n) || n < 1) return;
    if (!into && machine.pockets && n > machine.pockets) {
      setErrorMsg(t('add.slotPast', { slot: n, machine: machine.name, max: machine.pockets }));
      return;
    }
    if (toolsForMachine.some((x) => slotOf(x) === n && x.category !== 'empty' && x.id !== into?.id)) {
      setErrorMsg(t('add.slotUsed', { slot: n }));
      return;
    }
    const id = into?.id ?? toolsForMachine.find((x) => slotOf(x) === n)?.id ?? generateId();
    setIsSaving(true);
    setErrorMsg(null);
    try {
      await saveTool(selectedMachine, { ...toolFromCatalog(picked, n, id), pocket: into?.pocket, code: picked.code });
      cancelForm();
      setExpandedId(null);
      setPicked(null);
    } catch (err: any) {
      setErrorMsg(err?.message || t('errors.saveFailed'));
    } finally {
      setIsSaving(false);
    }
  };

  const cancelForm = () => {
    setIsAdding(false);
    setEditingId(null);
    setErrorMsg(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!toolForm.number || isSaving) return;

    const num = Number(toolForm.number);
    
    if (machine?.brand === 'HAAS' && machine.pockets && num > machine.pockets) {
      setErrorMsg(t('errors.maxSlots', { machine: machine.name, max: machine.pockets }));
      return;
    }

    const isEmptySlot = !toolForm.description?.trim() && !toolForm.diameter && !toolForm.length;
    let categoryToUse = toolForm.category || 'empty';
    if (isEmptySlot) {
      categoryToUse = 'empty';
    }

    // Check for unique T-number
    const existingTool = toolsForMachine.find(t => t.number === num);
    if (existingTool && existingTool.id !== editingId && existingTool.category !== 'empty') {
      setErrorMsg(t('errors.numberUsed', { number: num }));
      return;
    }
    // A size typed is a number (text fields now, for the comma: "abc" or "2.5.5" would have saved a Ø0 tool).
    const sizeBad = (v: unknown) => String(v ?? '').trim() !== '' && !(Number(v) >= 0);
    if (sizeBad(toolForm.diameter) || sizeBad(toolForm.length)) {
      setErrorMsg(t('errors.badSize'));
      return;
    }
    // T0 calls no tool; one tool per slot (the server holds both too). A tool already sharing a slot keeps it.
    if (categoryToUse !== 'empty' && !(num >= 1)) {
      setErrorMsg(t('errors.numberZero'));
      return;
    }
    const slotNow = toolForm.pocket ? Number(toolForm.pocket) : num;
    const was = toolsForMachine.find((x) => x.id === editingId);
    if (categoryToUse !== 'empty' && (!was || slotOf(was) !== slotNow) && toolsForMachine.some((x) => slotOf(x) === slotNow && x.category !== 'empty' && x.id !== editingId && x.number !== num)) {
      setErrorMsg(t('add.slotUsed', { slot: slotNow }));
      return;
    }

    // Ensure tool description has a fallback name if left empty
    const resolvedDescription = toolForm.description?.trim() 
      ? toolForm.description.trim() 
      : (categoryToUse === 'empty' ? t('emptySlot') : `${catUpper(categoryToUse)} D${toolForm.diameter || '-'}`);

    const newTool: Tool = {
      id: editingId || (existingTool ? existingTool.id : generateId()),
      number: num,
      pocket: toolForm.pocket ? Number(toolForm.pocket) : undefined,
      category: categoryToUse,
      description: resolvedDescription,
      diameter: Number(toolForm.diameter) || 0,
      length: Number(toolForm.length) || 0,
      materials: toolForm.materials,
      changed: true
    };

    setIsSaving(true);
    setErrorMsg(null);
    try {
      await saveTool(selectedMachine, newTool);
      cancelForm();
      setExpandedId(null);
    } catch (err: any) {
      setErrorMsg(err?.message || t('errors.saveFailed'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!window.confirm(t('confirm.deleteTool'))) return;
    setIsSaving(true);
    try {
      await deleteTool(selectedMachine, id);
      if (expandedId === id) setExpandedId(null);
      if (editingId === id) cancelForm();
    } catch (err: any) {
      setErrorMsg(err?.message || t('errors.deleteFailed'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleToolClick = (tool: Tool) => {
    if (tool.changed) {
      acknowledgeTool(selectedMachine, tool.id);
    }

    if (expandedId === tool.id) {
      setExpandedId(null);
      if (editingId === tool.id) {
        setIsAdding(false);
        setEditingId(null);
      }
    } else {
      setExpandedId(tool.id);
      setIsAdding(true);
      setEditingId(tool.id);
      setErrorMsg(null);
      setPicked(null);
      setToolForm({ ...tool });
    }
  };

  const getToolIcon = (category: string) => {
    switch(category.toLowerCase()) {
      case 'foret': return <DrillIcon size={18} />;
      case 'fraise': return <EndMillIcon size={18} />;
      case 'fraise ebauche': return <RoughingEndMillIcon size={18} />;
      case 'fraise finition': return <EndMillIcon size={18} />;
      case 'pointeur': return <CenterDrillIcon size={18} />;
      case 'chanfrein': return <ChamferIcon size={18} />;
      case 'tourteau': return <FaceMillIcon size={18} />;
      case 'fraise boule': return <BallNoseIcon size={18} />;
      case 'taraud': return <TapIcon size={18} />;
      case 'alesoir': return <DrillIcon size={18} />;
      case 'empty': return <EmptyIcon size={18}  />;
      default: return <EndMillIcon size={18} />;
    }
  };

  return (
    <div className="flex flex-col h-full space-y-4 max-w-7xl mx-auto w-full pb-12">
      <AnimatePresence>
        {showImport && <ToolExcelImport key="excel-import" onClose={() => setShowImport(false)} />}
        {showCatalog && <ToolCatalogDialog key="tool-catalog" catalog={catalog} isAdmin={isAdmin} onClose={() => setShowCatalog(false)} onSaved={setCatalog} />}
      </AnimatePresence>
      {/* Top Header Panel */}
      <div className="glass-panel p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-[var(--radius-md)] bg-[var(--blue-500)]/15 border border-[var(--blue-500)]/30 text-[var(--blue-text)]">
              <Server size={20} />
            </div>
            <h2 className="text-xl font-bold text-[var(--text-primary)]">
              {t('header.title')}
            </h2>
          </div>
          <p className="text-xs text-[var(--text-secondary)] mt-1.5 pl-1">
            {t('header.subtitle')}
          </p>
        </div>
        
        <div className="flex flex-wrap items-center gap-3">
          <div className="w-48">
            <select 
              aria-label={t('common:a11y.machine')}
              value={selectedMachine}
              onChange={(e) => {
                setSelectedMachine(e.target.value as MachineId);
                cancelForm();
                setExpandedId(null);
              }}
              className="aurora-input w-full font-semibold cursor-pointer text-xs py-2"
            >
              {toolMachines.length === 0 && (
                <option value="" className="bg-[var(--bg-panel)] text-[var(--text-primary)]">{t('header.noMachines')}</option>
              )}
              {toolMachines.map(m => (
                <option key={m.id} value={m.id} className="bg-[var(--bg-panel)] text-[var(--text-primary)]">{m.name}</option>
              ))}
            </select>
          </div>

          {catalogOn && (
            <button onClick={() => setShowCatalog(true)} className="btn-secondary text-xs py-2 px-4 whitespace-nowrap shrink-0" title={t('catalog.openHint')}>
              <Database size={15} className="text-[var(--blue-text)]" aria-hidden />
              <span>{t('catalog.open')}</span>
            </button>
          )}

          {user?.role === 'ADMIN' && connection !== 'offline' && (
            <button
              onClick={() => setShowImport(true)}
              className="btn-secondary text-xs py-2 px-4 whitespace-nowrap shrink-0"
              title={t('header.importExcelHint')}
            >
              <FileSpreadsheet size={15} className="text-[var(--green-500)]" />
              <span>{t('header.importExcel')}</span>
            </button>
          )}

          {!isAdding && machine && (
            <button
              onClick={openAdd}
              className="btn-primary text-xs py-2 px-4 whitespace-nowrap shrink-0"
            >
              <Plus size={15} />
              <span>{t('header.addTool')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Database Container */}
      <div className="aurora-card p-0 flex flex-col overflow-hidden">
        {/* Table Top Header */}
        <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[rgba(var(--surface),0.6)] flex flex-wrap justify-between items-center gap-x-4 gap-y-2">
          <div className="flex items-center gap-2">
            <span className="section-label text-[var(--text-primary)]">
              {t('list.slots', { machine: machineLabel })}
            </span>
            <span className="badge-neutral text-xs py-0 px-2 font-mono whitespace-nowrap">
              {t('list.toolCount', { count: toolsForMachine.length })}
            </span>
          </div>
          <div className="relative w-full sm:w-72">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)] pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('list.search')}
              aria-label={t('list.search')}
              className="aurora-input pl-9 w-full text-xs"
            />
          </div>
          <span className="text-xs text-[var(--text-tertiary)] flex items-center gap-1.5">
            {!toolboxLoaded && connection !== 'offline' && <RefreshCw size={11} className="animate-spin" />}
            {connection === 'offline' ? t('list.offline') : t('list.clickToEdit')}
          </span>
        </div>

        {/* Content Area */}
        <div className="p-4 md:p-6 space-y-3 overflow-y-auto">
          {/* Add a tool from the tool database (A034): the next slot, then dropdowns that narrow each other */}
          {isAdding && !editingId && catalogOn && !byHand && (
            <div className="glass-panel p-5 mb-4 border border-[var(--blue-500)]/40 animate-in fade-in zoom-in-95 duration-200 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="section-label text-[var(--blue-text)]">{t('add.title', { machine: machineLabel })}</span>
                {isAdmin && (
                  <button type="button" onClick={() => setByHand(true)} className="no-glass text-xs underline text-[var(--text-secondary)] hover:text-[var(--text-primary)] min-h-[36px]">
                    {t('add.byHand')}
                  </button>
                )}
              </div>
              {!catalog ? (
                <RefreshCw size={16} className="animate-spin text-[var(--text-tertiary)]" aria-hidden />
              ) : !catalog.tools.length ? (
                <p className="text-sm text-[var(--text-secondary)]">{isAdmin ? t('catalog.empty') : t('catalog.emptyUser')}</p>
              ) : (
                <>
                  <label className="block w-44">
                    <span className="section-label block mb-1">{t('add.slot')}</span>
                    <input
                      type="number"
                      min={1}
                      max={machine?.pockets ?? undefined}
                      value={slot}
                      onChange={(e) => setSlot(e.target.value)}
                      className="aurora-input w-full text-xs min-h-[40px]"
                      aria-describedby="add-slot-hint"
                    />
                    <span id="add-slot-hint" className="block text-xs text-[var(--text-tertiary)] mt-1">
                      {freeSlot === null ? t('add.full', { max: machine?.pockets, machine: machineLabel }) : t('add.slotHint')}
                    </span>
                  </label>
                  <ToolCatalogPicker tools={catalog.tools} picked={picked} onPick={setPicked} />
                </>
              )}
              {errorMsg && <div role="alert" className="badge-danger py-2 px-3 text-xs font-semibold">{errorMsg}</div>}
              <div className="flex justify-end gap-3">
                <button type="button" onClick={cancelForm} className="btn-secondary text-xs py-2 px-4">
                  {t('common:actions.cancel')}
                </button>
                <button
                  type="button"
                  onClick={() => void saveFromCatalog(null)}
                  disabled={!picked || !slot || isSaving || connection === 'offline'}
                  className="btn-primary text-xs py-2 px-5"
                >
                  {isSaving ? <RefreshCw size={14} className="animate-spin" /> : <Check size={14} />}
                  <span>{picked ? t('add.addToSlot', { slot }) : t('add.pickFirst')}</span>
                </button>
              </div>
            </div>
          )}

          {/* Add New Tool Form Card (typed by hand: where there is no tool database, or an admin) */}
          {isAdding && !editingId && (!catalogOn || byHand) && (
            <div className="glass-panel p-5 mb-4 border border-[var(--blue-500)]/40 animate-in fade-in zoom-in-95 duration-200">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <span className="section-label text-[var(--blue-text)]">
                  {t('form.addTitle', { machine: machineLabel })}
                </span>
                {catalogOn && (
                  <button type="button" onClick={() => setByHand(false)} className="no-glass text-xs underline text-[var(--text-secondary)] hover:text-[var(--text-primary)] min-h-[36px]">
                    {t('add.fromDatabase')}
                  </button>
                )}
              </div>
              <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="col-span-1 md:col-span-3">
                  <label className="section-label block mb-1.5 text-[var(--accent-primary)] font-bold">
                    {t('form.description')}
                  </label>
                  <input 
                    type="text" 
                    value={toolForm.description || ''} 
                    onChange={e => setToolForm({ ...toolForm, description: e.target.value })}
                    className="aurora-input w-full text-xs font-semibold"
                    placeholder={t('form.descriptionPlaceholder')}
                  />
                </div>
                <div>
                  <label className="section-label block mb-1.5">{t('form.number')}</label>
                  <input 
                    type="number" 
                    required 
                    value={toolForm.number || ''} 
                    onChange={e => setToolForm({ ...toolForm, number: e.target.value as any })}
                    className="aurora-input w-full text-xs"
                    placeholder={t('form.numberPlaceholder')}
                  />
                </div>
                <div>
                  <label className="section-label block mb-1.5">{t('form.pocket')}</label>
                  <input 
                    type="number" 
                    value={toolForm.pocket || ''} 
                    onChange={e => setToolForm({ ...toolForm, pocket: e.target.value as any })}
                    className="aurora-input w-full text-xs"
                    placeholder={t('form.pocketPlaceholder')}
                  />
                </div>
                <div>
                  <label className="section-label block mb-1.5">{t('form.category')}</label>
                  <select 
                    aria-label={t('common:a11y.category')}
                    value={toolForm.category || 'empty'} 
                    onChange={e => setToolForm({ ...toolForm, category: e.target.value as ToolCategory })}
                    className="aurora-input w-full text-xs cursor-pointer"
                  >
                    {TOOL_CATEGORIES.map(cat => <option key={cat} value={cat} className="bg-[var(--bg-panel)]">{catUpper(cat)}</option>)}
                  </select>
                </div>
                <div>
                  <label className="section-label block mb-1.5">{t('form.diameter')}</label>
                  <input 
                    type="text" 
                    inputMode="decimal" 
                    value={toolForm.diameter || ''} 
                    onChange={e => setToolForm({ ...toolForm, diameter: e.target.value.replace(',', '.') as any })}
                    className="aurora-input w-full text-xs"
                  />
                </div>
                <div>
                  <label className="section-label block mb-1.5">{t('form.length')}</label>
                  <input 
                    type="text" 
                    inputMode="decimal" 
                    value={toolForm.length || ''} 
                    onChange={e => setToolForm({ ...toolForm, length: e.target.value.replace(',', '.') as any })}
                    className="aurora-input w-full text-xs"
                  />
                </div>
                <div className="col-span-1 md:col-span-3">
                  <label className="section-label block mb-1.5">{t('form.materials')}</label>
                  <div className="flex flex-wrap gap-2 mt-1">
                    {MATERIALS.map(mat => {
                      const isSelected = (toolForm.materials || []).includes(mat);
                      return (
                        <button 
                          key={mat} 
                          type="button" 
                          onClick={() => toggleMaterial(mat)}
                          className={`px-2.5 py-1 text-xs font-medium rounded-full border transition cursor-pointer ${
                            isSelected 
                              ? 'badge-positive border-[var(--green-500)] text-[var(--green-500)]' 
                              : 'badge-neutral'
                          }`}
                        >
                          {mat}
                        </button>
                      );
                    })}
                  </div>
                </div>
                
                {errorMsg && (
                  <div className="col-span-1 md:col-span-3 badge-danger py-2 px-3 text-xs font-semibold">
                    {errorMsg}
                  </div>
                )}
                
                <div className="col-span-1 md:col-span-3 flex justify-end gap-3 mt-2">
                  <button 
                    type="button" 
                    onClick={cancelForm} 
                    className="btn-secondary text-xs py-2 px-4"
                  >
                    {t('common:actions.cancel')}
                  </button>
                  <button 
                    type="submit" 
                    disabled={isSaving || connection === 'offline'}
                    className="btn-primary text-xs py-2 px-5"
                  >
                    {isSaving ? <RefreshCw size={14} className="animate-spin" /> : <Check size={14}/>}
                    <span>{isSaving ? t('common:status.saving') : t('form.saveTool')}</span>
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* List of Tools */}
          <div className="flex flex-col gap-2.5">
            {shown.map((tool, toolIdx) => {
              const isChanged = tool.changed;
              const isExpanded = expandedId === tool.id;

              return (
                <div 
                  key={tool.id} 
                  style={{ '--i': toolIdx } as React.CSSProperties}
                  className={`wave-in flex flex-col rounded-[var(--radius-md)] border transition ${
                    isChanged 
                      ? 'border-[var(--orange-500)]/50 bg-[rgba(224,138,77,0.08)]' 
                      : 'border-[var(--border-subtle)] bg-[var(--bg-card)] hover:bg-[var(--bg-card-hover)]'
                  }`}
                >
                  {/* Tool Data Row */}
                  <div 
                    onClick={() => handleToolClick(tool)}
                    className="flex flex-col sm:flex-row items-start sm:items-center p-3.5 sm:p-4 gap-4 cursor-pointer transition-colors"
                  >
                    <div className="flex items-center gap-4 min-w-0 w-full sm:w-80 sm:shrink-0">
                      <div className={`relative flex items-center justify-center p-2 rounded-[var(--radius-sm)] font-bold w-full max-w-[100px] shrink-0 gap-2 ${
                        isChanged ? 'bg-[var(--orange-500)] text-white shadow-[0_0_8px_var(--orange-glow)]' : 'bg-[var(--bg-input)] border border-[var(--border-subtle)] text-[var(--text-primary)]'
                      }`}>
                        {tool.pocket !== undefined && (
                          <div className="absolute -top-2 -left-2 w-5 h-5 bg-[var(--rose-500)] rounded-full text-white flex items-center justify-center text-xs font-bold shadow-xs">
                            {tool.pocket}
                          </div>
                        )}
                        {getToolIcon(tool.category)}
                        <span className="font-mono text-xs">T{tool.number}</span>
                      </div>
                      <div className="flex flex-col min-w-0">
                        <span className="font-bold text-xs text-[var(--text-primary)] line-clamp-2 break-words" title={tool.description}>
                          {tool.description ? tool.description : (tool.category === 'empty' ? t('emptySlot') : `${catUpper(tool.category)} D${tool.diameter}`)}
                        </span>
                        <div className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] mt-0.5 font-mono">
                          <span className="capitalize">{tool.category === 'empty' ? t('emptySlot') : catName(tool.category)}</span>
                          {tool.pocket !== undefined && (
                            <>
                              <span>•</span>
                              <span>{t('list.slot', { pocket: tool.pocket })}</span>
                            </>
                          )}
                        </div>
                        {tool.materials && tool.materials.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1">
                            {tool.materials.map(m => (
                              <span key={m} className="badge-neutral text-xs py-0 px-1 font-semibold">{m}</span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex-1 flex flex-wrap gap-x-8 gap-y-1 font-mono text-xs">
                      {tool.category !== 'empty' && (
                        <>
                          <div className="flex items-center gap-2">
                            <span className="text-[var(--text-tertiary)] font-bold text-xs tracking-wider">{t('list.dia')}</span>
                            <span className="text-[var(--text-primary)] font-bold tabular-nums">
                              {tool.diameter ? mm2(tool.diameter) : '-'} {t('common:units.mm')}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-[var(--text-tertiary)] font-bold text-xs tracking-wider">{t('list.len')}</span>
                            <span className="text-[var(--text-primary)] font-bold tabular-nums">
                              {tool.length ? mm2(tool.length) : '-'} {t('common:units.mm')}
                            </span>
                          </div>
                        </>
                      )}
                    </div>
                    
                    {isChanged && (
                      <div className="hidden md:flex items-center gap-1.5 text-xs font-bold badge-warning py-0.5 px-2">
                        <AlertCircle size={12}/> {t('list.modified')}
                      </div>
                    )}
                  </div>

                  {/* Where tools come from the tool database (not an admin): another tool from it for this slot, or delete */}
                  {isExpanded && editingId === tool.id && catalogOn && !isAdmin && (
                    <div className="p-4 bg-[var(--bg-input)] border-t border-[var(--border-subtle)] rounded-b-[var(--radius-md)] space-y-3">
                      <span className="section-label block">{t('add.change', { slot: slotOf(tool) })}</span>
                      {catalog?.tools.length ? (
                        <ToolCatalogPicker tools={catalog.tools} picked={picked} onPick={setPicked} />
                      ) : (
                        <p className="text-xs text-[var(--text-secondary)]">{t('catalog.emptyUser')}</p>
                      )}
                      {errorMsg && <div role="alert" className="badge-danger py-2 px-3 text-xs font-semibold">{errorMsg}</div>}
                      <div className="flex flex-wrap justify-between items-center gap-2 border-t border-[var(--border-subtle)] pt-3">
                        <button type="button" onClick={(e) => handleDelete(tool.id, e)} disabled={isSaving || connection === 'offline'} className="btn-danger text-xs py-1.5 px-3">
                          <Trash2 size={13} />
                          <span>{t('common:actions.delete')}</span>
                        </button>
                        <div className="flex gap-2">
                          <button type="button" onClick={() => { cancelForm(); setExpandedId(null); }} className="btn-secondary text-xs py-1.5 px-3">
                            {t('common:actions.cancel')}
                          </button>
                          <button type="button" onClick={() => void saveFromCatalog(tool)} disabled={!picked || isSaving || connection === 'offline'} className="btn-primary text-xs py-1.5 px-4">
                            {isSaving ? <RefreshCw size={14} className="animate-spin" /> : <Check size={14} />}
                            <span>{picked ? t('add.saveChange', { slot: slotOf(tool) }) : t('add.pickFirst')}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Inline Edit Form when Expanded */}
                  {isExpanded && editingId === tool.id && (!catalogOn || isAdmin) && (
                    <div className="p-4 bg-[var(--bg-input)] border-t border-[var(--border-subtle)] rounded-b-[var(--radius-md)] animate-in fade-in duration-150">
                      <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div className="col-span-1 md:col-span-3">
                          <label className="section-label block mb-1.5 text-[var(--accent-primary)] font-bold">
                            {t('form.description')}
                          </label>
                          <input 
                            type="text" 
                            value={toolForm.description || ''} 
                            onChange={e => setToolForm({ ...toolForm, description: e.target.value })}
                            className="aurora-input w-full text-xs font-semibold"
                            placeholder={t('form.descriptionPlaceholder')}
                          />
                        </div>
                        <div>
                          <label className="section-label block mb-1.5">{t('form.number')}</label>
                          <input 
                            type="number" 
                            required 
                            value={toolForm.number || ''} 
                            onChange={e => setToolForm({ ...toolForm, number: e.target.value as any })}
                            className="aurora-input w-full text-xs"
                          />
                        </div>
                        <div>
                          <label className="section-label block mb-1.5">{t('form.pocket')}</label>
                          <input 
                            type="number" 
                            value={toolForm.pocket || ''} 
                            onChange={e => setToolForm({ ...toolForm, pocket: e.target.value as any })}
                            className="aurora-input w-full text-xs"
                          />
                        </div>
                        <div>
                          <label className="section-label block mb-1.5">{t('form.category')}</label>
                          <select 
                            aria-label={t('common:a11y.category')}
                            value={toolForm.category || 'empty'} 
                            onChange={e => setToolForm({ ...toolForm, category: e.target.value as ToolCategory })}
                            className="aurora-input w-full text-xs cursor-pointer"
                          >
                            {TOOL_CATEGORIES.map(cat => <option key={cat} value={cat} className="bg-[var(--bg-panel)]">{catUpper(cat)}</option>)}
                          </select>
                        </div>
                        <div>
                          <label className="section-label block mb-1.5">{t('form.diameter')}</label>
                          <input 
                            type="text" 
                            inputMode="decimal" 
                            value={toolForm.diameter || ''} 
                            onChange={e => setToolForm({ ...toolForm, diameter: e.target.value.replace(',', '.') as any })}
                            className="aurora-input w-full text-xs"
                          />
                        </div>
                        <div>
                          <label className="section-label block mb-1.5">{t('form.length')}</label>
                          <input 
                            type="text" 
                            inputMode="decimal" 
                            value={toolForm.length || ''} 
                            onChange={e => setToolForm({ ...toolForm, length: e.target.value.replace(',', '.') as any })}
                            className="aurora-input w-full text-xs"
                          />
                        </div>
                        <div className="col-span-1 md:col-span-3">
                          <label className="section-label block mb-1.5">{t('form.materials')}</label>
                          <div className="flex flex-wrap gap-2 mt-1">
                            {MATERIALS.map(mat => {
                              const isSelected = (toolForm.materials || []).includes(mat);
                              return (
                                <button 
                                  key={mat} 
                                  type="button" 
                                  onClick={() => toggleMaterial(mat)}
                                  className={`px-2.5 py-1 text-xs font-medium rounded-full border transition cursor-pointer ${
                                    isSelected 
                                      ? 'badge-positive border-[var(--green-500)] text-[var(--green-500)]' 
                                      : 'badge-neutral'
                                  }`}
                                >
                                  {mat}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                        
                        {errorMsg && (
                          <div className="col-span-1 md:col-span-3 badge-danger py-2 px-3 text-xs font-semibold">
                            {errorMsg}
                          </div>
                        )}
                        
                        <div className="col-span-1 md:col-span-3 flex justify-between items-center mt-2 border-t border-[var(--border-subtle)] pt-3">
                          <button 
                            type="button"
                            onClick={(e) => handleDelete(tool.id, e)}
                            disabled={isSaving || connection === 'offline'}
                            className="btn-danger text-xs py-1.5 px-3"
                          >
                            <Trash2 size={13} />
                            <span>{t('common:actions.delete')}</span>
                          </button>

                          <div className="flex gap-2">
                            <button 
                              type="button" 
                              onClick={() => { cancelForm(); setExpandedId(null); }} 
                              className="btn-secondary text-xs py-1.5 px-3"
                            >
                              {t('common:actions.cancel')}
                            </button>
                            <button 
                              type="submit" 
                              disabled={isSaving || connection === 'offline'}
                              className="btn-primary text-xs py-1.5 px-4"
                            >
                              {isSaving ? <RefreshCw size={14} className="animate-spin" /> : <Check size={14}/>}
                              <span>{isSaving ? t('common:status.saving') : t('form.saveUpdates')}</span>
                            </button>
                          </div>
                        </div>
                      </form>
                    </div>
                  )}
                </div>
              );
            })}
            
            {toolsForMachine.length > 0 && shown.length === 0 && (
              <p className="py-10 text-center text-sm text-[var(--text-secondary)]">{t('list.noMatch', { query: query.trim() })}</p>
            )}
            {toolsForMachine.length === 0 && !isAdding && (
              <div className="py-16 text-center text-[var(--text-tertiary)] flex flex-col items-center">
                <CircleDashed size={44} className="opacity-30 mb-3"/>
                <p className="text-sm font-semibold text-[var(--text-secondary)]">{t('list.emptyTitle', { machine: machineLabel })}</p>
                <p className="text-xs text-[var(--text-tertiary)] mt-1">{t('list.emptyHint')}</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
