<template>
  <div class="layout">
    <main class="center">
      <CanvasEditor />
      <PaletteH />
    </main>
    <aside class="right">
      <PropertiesPanel />
    </aside>
  </div>
</template>

<script setup lang="ts">

import CanvasEditor from '@/modules/editor/components/CanvasEditor.vue'
import PropertiesPanel from '@/modules/editor/components/PropertiesPanel.vue'
import PaletteH from '@/modules/editor/components/PaletteH.vue'

</script>

<style scoped>
.layout {
  display: grid;
  grid-template-columns: 1fr 0fr 0px;
  gap: 12px;
  color: white;
  background-color: #333;
}

.left,
.right {
  border: 1px solid #eee;
  border-radius: 6px;
  padding: 8px;
  color: white;
  background-color: #333;
}

.center {
  min-width: 0;
}
</style>
