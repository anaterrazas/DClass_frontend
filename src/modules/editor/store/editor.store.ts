// @/modules/editor/store/editor.store.ts
import { defineStore } from 'pinia'
import type { CanvasEngine, RelationKind } from '@/modules/editor/services/canvas.engine'
import { downloadZipGenerador, importarBocetoService, sendPrompt,downloadFlutter } from '../services/editorService'

export type Tool = 'select' | 'add-class' | 'add-link' | 'add-assoc-class'
type ImportMode = 'append' | 'replace'

/** (Opcional) tipado del JSON “simple” si no fuera v2 */
type ImportedDiagramSimple = {
  classes?: Array<{
    id?: string
    name: string
    x?: number
    y?: number
    w?: number
    h?: number
    attributes?: Array<{
      name: string
      type?: string
      visibility?: string
      vis?: string
      default?: unknown
      initialValue?: unknown
      readonly?: boolean
      static?: boolean
      multiplicity?: string
    }>
    methods?: Array<{
      name?: string
      params?: Array<{ name?: string; type?: string; default?: unknown; initialValue?: unknown }>
      returnType?: string
      type?: string
      visibility?: string
      vis?: string
      static?: boolean
      abstract?: boolean
    }>
  }>
  relations?: Array<{
    id?: string
    from?: string
    to?: string
    sourceId?: string
    targetId?: string
    kind: RelationKind | 'AssociationClass' | string
    labels?: Record<string, string>
    assocClassId?: string
    anchorSrc?: any
    anchorTgt?: any
  }>
}

export const useEditorStore = defineStore('editor', {
  state: () => ({
    // ---- Editor / Canvas
    engine: null as CanvasEngine | null,
    selected: { kind: null as null | 'class' | 'link', id: null as string | null },
    tool: 'select' as Tool,
    firstForLink: null as string | null,
    relationKind: 'Associate' as RelationKind,

    // ---- Loading
    loadingExport: false,
    loadingImport: false,
    loadingPrompt: false,

    // ---- Realtime (inyectado desde useSalaSocket)
    // Debe ser un callback sin argumentos que emita state:replace usando el engine actual
    broadcastReplace: null as null | (() => void),
  }),
  getters: {
    selectedId(state): string | null {
      return state.selected.kind === 'class' ? state.selected.id : null
    },
    loading(state): boolean {
      return state.loadingExport || state.loadingImport
    },
  },
  actions: {
    /* =========================
       REGISTRO DEL EMISOR RT
    ========================== */
    /** Llamar una vez desde el componente donde usas useSalaSocket */
    setRealtimeBroadcaster(fn?: () => void) {
      this.broadcastReplace = fn ?? null
    },

    /* =========================
       EXPORTACIÓN SPRING BOOT
    ========================== */
    async exportSpringBoot(diagramaJson: object | undefined | null) {
      try {
        if (!diagramaJson) throw new Error('No hay diagrama para exportar')
        this.loadingExport = true
        await downloadZipGenerador({
          projectName: 'demo-sources',
          includeDto: true,
          diagram: diagramaJson,
        })
      } catch (err) {
        console.error(err)
      } finally {
        this.loadingExport = false
      }
    },

        /* =========================
       EXPORTACIÓN FLUTTER
    ========================== */
    async exportFlutter(diagramaJson: object | undefined | null) {
      try {
        if (!diagramaJson) throw new Error('No hay diagrama para exportar')
        this.loadingExport = true
        await downloadFlutter({
          app_name: 'mi_flutter_app',
          api_base_url: 'http://localhost:8080',
          diagram: diagramaJson,
        })
      } catch (err) {
        console.error(err)
      } finally {
        this.loadingExport = false
      }
    },

    /* =========================
       ENVIAR EL PROMPT
    ========================== */
    async sendPrompt(prompt: string, opts?: { replace?: boolean }) {
      try {
        if (!this.engine) throw new Error('Engine no inicializado')
        this.loadingPrompt = true

        const current = this.engine.toExportJSONv2()
        const updated = await sendPrompt(prompt, current) // <-- ya es v2
        console.log("Luego de imprimir")
        console.log(updated)
        this.engine.fromExportJSONv2(updated, {
          replace: opts?.replace ?? true,
          autosize: true,
        })
        console.log("Actualizar")
        // 🔊 Reemplazo global en todas las sesiones conectadas
        try { this.broadcastReplace?.() } catch (e) { console.warn('broadcastReplace error', e) }

        this.setSelected(null, null)
        this.resetTool()
      } finally {
        this.loadingPrompt = false
      }
    },

    /* =========================
       IMPORTAR BOCETO (imagen → JSON → engine)
    ========================== */
    async importarBoceto(file: File, opts?: { mode?: 'append' | 'replace' }) {
      if (!file) return
      const mode = opts?.mode ?? 'append'
      this.loadingImport = true
      try {
        const v2 = await importarBocetoService({ file }) // <-- ya es v2

        if (!this.engine) throw new Error('Engine no inicializado')

        if (mode === 'append') {
          this.makeIdsUniqueAgainstCurrent(v2)
          this.offsetToRightOfCurrent(v2, 60)
        }

        this.engine.fromExportJSONv2(v2, {
          replace: mode === 'replace',
          autosize: true,
        })

        // 🔊 Reemplazo global en todas las sesiones conectadas
        try { this.broadcastReplace?.() } catch (e) { console.warn('broadcastReplace error', e) }

        this.setSelected(null, null)
        this.resetTool()
      } finally {
        this.loadingImport = false
      }
    },

    /** Detecta ExportDiagramModelV2 (classes{}, links{}) */
    isExportV2(obj: any): obj is { classes: Record<string, any>, links: Record<string, any> } {
      return !!obj
        && typeof obj === 'object'
        && obj.classes && typeof obj.classes === 'object' && !Array.isArray(obj.classes)
        && obj.links && typeof obj.links === 'object' && !Array.isArray(obj.links)
    },

    /** Desenvuelve payloads { success, data } y parsea ```json fences``` si vienen como string */
    unwrapDiagramPayload(raw: any): any {
      const candidate = raw?.data ?? raw
      if (typeof candidate === 'string') {
        // extrae JSON de ```json ... ```
        const m = /```json\s*([\s\S]*?)```/i.exec(candidate)
        if (m?.[1]) return JSON.parse(m[1])
        const i = candidate.indexOf('{'), j = candidate.lastIndexOf('}')
        if (i >= 0 && j > i) return JSON.parse(candidate.slice(i, j + 1))
        throw new Error('No se pudo extraer JSON válido del backend')
      }
      return candidate
    },

    /** Transforma la salida “simple” (arrays) a ExportDiagramModelV2 (records) */
    toExportV2FromSimple(simple: ImportedDiagramSimple | any) {
      const classesArr = Array.isArray(simple?.classes) ? simple.classes : []
      const relsArr = Array.isArray(simple?.relations) ? simple.relations : []

      const classes: Record<string, any> = {}
      for (const c of classesArr) {
        const id = c.id ?? crypto.randomUUID()
        classes[id] = {
          id,
          x: Math.round(c.x ?? 0),
          y: Math.round(c.y ?? 0),
          w: Math.round(c.w ?? 170),
          h: Math.round(c.h ?? 70),
          name: c.name ?? 'Tabla',
          attributes: Array.isArray(c.attributes)
            ? c.attributes.map((a: any) => ({
              name: a?.name ?? 'attr',
              type: a?.type ?? 'string',
              visibility: a?.visibility ?? a?.vis ?? undefined,
              default: a?.default ?? a?.initialValue ?? undefined,
              readonly: !!a?.readonly,
              static: !!a?.static,
              multiplicity: a?.multiplicity ?? undefined,
            }))
            : [],
          methods: Array.isArray(c.methods)
            ? c.methods.map((m: any) => ({
              name: m?.name ?? 'op',
              params: Array.isArray(m?.params)
                ? m.params.map((p: any) => ({
                  name: p?.name ?? 'p',
                  type: p?.type ?? undefined,
                  default: p?.default ?? p?.initialValue ?? undefined,
                }))
                : [],
              returnType: m?.returnType ?? m?.type ?? undefined,
              visibility: m?.visibility ?? m?.vis ?? undefined,
              static: !!m?.static,
              abstract: !!m?.abstract,
            }))
            : [],
        }
      }

      const links: Record<string, any> = {}
      const mapKind = (k: string): RelationKind | 'AssociateClass' => {
        const s = (k ?? '').toLowerCase()
        if (s.startsWith('assocclass') || s === 'associationclass') return 'AssociateClass'
        if (s.startsWith('assoc')) return 'Associate'
        if (s.startsWith('aggr')) return 'Aggregate'
        if (s.startsWith('comp')) return 'Compose'
        if (s.startsWith('gen') || s === 'inheritance') return 'Generalize'
        if (s.startsWith('dep')) return 'Dependency'
        return 'Associate'
      }

      // Mapa nombre → id (si relaciones vinieran con nombres en lugar de ids)
      const idByName = new Map<string, string>()
      for (const [id, c] of Object.entries(classes)) idByName.set((c as any).name, id)

      for (const r of relsArr) {
        const lid = r.id ?? crypto.randomUUID()
        const srcId = r.sourceId ?? idByName.get(r.from as string) ?? r.from
        const tgtId = r.targetId ?? idByName.get(r.to as string) ?? r.to
        links[lid] = {
          id: lid,
          kind: mapKind(String(r.kind)),
          sourceId: srcId,
          targetId: tgtId,
          labels: r.labels ?? {},
          assocClassId: r.assocClassId ?? undefined,
          anchorSrc: r.anchorSrc ?? null,
          anchorTgt: r.anchorTgt ?? null,
        }
      }

      return { classes, links } // ExportDiagramModelV2
    },

    /** Evita choque de IDs al hacer append (remapea y actualiza links) */
    makeIdsUniqueAgainstCurrent(v2: { classes: Record<string, any>; links: Record<string, any> }) {
      if (!this.engine) return
      const usedClassIds = new Set(Object.keys(this.engine.model.classes))
      const usedLinkIds = new Set(Object.keys(this.engine.model.links))

      const remap: Record<string, string> = {}

      // Clases
      for (const [id, c] of Object.entries(v2.classes)) {
        if (usedClassIds.has(id)) {
          const nid = crypto.randomUUID()
          remap[id] = nid
          c.id = nid
          v2.classes[nid] = c
          delete v2.classes[id]
        }
      }

      // Links
      for (const [id, l] of Object.entries(v2.links)) {
        if (usedLinkIds.has(id)) {
          const nid = crypto.randomUUID()
          l.id = nid
          v2.links[nid] = l
          delete v2.links[id]
        }
        if (remap[l.sourceId]) l.sourceId = remap[l.sourceId]
        if (remap[l.targetId]) l.targetId = remap[l.targetId]
        if (l.assocClassId && remap[l.assocClassId]) l.assocClassId = remap[l.assocClassId]
      }
    },

    /** Coloca el bloque importado a la derecha del diagrama actual (para no superponer) */
    offsetToRightOfCurrent(v2: { classes: Record<string, any> }, gap = 60) {
      if (!this.engine) return
      const nodes = Object.values(this.engine.model.classes)
      if (nodes.length === 0) return
      const maxX = Math.max(...nodes.map(n => n.x + n.w))
      const minY = Math.min(...nodes.map(n => n.y))

      const imported = Object.values(v2.classes)
      const minImportedX = Math.min(...imported.map((c: any) => c.x ?? 0))
      const minImportedY = Math.min(...imported.map((c: any) => c.y ?? 0))

      const dx = (maxX + gap) - (isFinite(minImportedX) ? minImportedX : 0)
      const dy = (minY) - (isFinite(minImportedY) ? minImportedY : 0)

      for (const c of imported) {
        c.x = Math.round((c.x ?? 0) + dx)
        c.y = Math.round((c.y ?? 0) + dy)
      }
    },

    /* =========================
       SELECCIÓN / HERRAMIENTAS
    ========================== */
    setEngine(e: CanvasEngine) { this.engine = e },
    setSelected(kind: null | 'class' | 'link', id: string | null) {
      this.selected.kind = kind
      this.selected.id = id
      if (!this.engine) return
      if (kind === 'class') this.engine.setSelectionClass(id)
      else if (kind === 'link') this.engine.setSelectionLink(id)
      else this.engine.clearSelection()
    },
    setSelectedClass(id: string | null) { this.setSelected(id ? 'class' : null, id) },
    setSelectedLink(id: string | null) { this.setSelected(id ? 'link' : null, id) },
    setSelectedById(id: string | null) {
      if (!this.engine || !id) return this.setSelected(null, null)
      if (this.engine.model.classes[id]) this.setSelected('class', id)
      else if (this.engine.model.links[id]) this.setSelected('link', id)
      else this.setSelected(null, null)
    },

    setTool(t: Tool) { this.tool = t },
    resetTool() { this.tool = 'select'; this.firstForLink = null },
    setFirstForLink(id: string | null) { this.firstForLink = id },
    setRelationKind(k: RelationKind) { this.relationKind = k },
    setAssociationClassMode() { this.relationKind = 'Associate'; this.tool = 'add-assoc-class'; this.firstForLink = null },
  },
})
