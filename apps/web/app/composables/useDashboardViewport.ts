// The iOS keyboard moves and resizes the visual viewport, not the fixed
// dashboard or its portalled sidebar. Leave pinch zoom to the browser.
export function useDashboardViewport() {
  onMounted(() => {
    const viewport = window.visualViewport
    if (!viewport || !window.matchMedia('(pointer: coarse)').matches)
      return

    const style = document.documentElement.style
    function reset() {
      style.removeProperty('--pi-top')
      style.removeProperty('--pi-height')
    }

    const sync = () => {
      if (viewport.scale !== 1)
        return reset()

      style.setProperty('--pi-top', `${viewport.offsetTop}px`)
      style.setProperty('--pi-height', `${viewport.height}px`)
    }

    sync()
    viewport.addEventListener('resize', sync)
    viewport.addEventListener('scroll', sync)
    onBeforeUnmount(() => {
      viewport.removeEventListener('resize', sync)
      viewport.removeEventListener('scroll', sync)
      reset()
    })
  })
}
