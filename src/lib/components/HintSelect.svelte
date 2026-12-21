<script lang="ts">
  import { tick } from "svelte";

  let {
    value,
    options,
    ariaLabel,
    onChange,
    style = "",
    buttonHint = "",
    id = undefined,
  }: {
    value: string;
    options: { value: string; label: string; hint?: string }[];
    ariaLabel: string;
    onChange: (value: string) => void;
    style?: string;
    buttonHint?: string;
    id?: string;
  } = $props();

  let rootEl: HTMLDivElement | undefined = $state();
  let buttonEl: HTMLButtonElement | undefined = $state();
  let menuEl: HTMLDivElement | undefined = $state();
  let open = $state(false);
  let menuStyle = $state("");

  const current = $derived(options.find((option) => option.value === value) ?? options[0]);

  function updateMenuPosition(): void {
    if (!buttonEl) return;
    const rect = buttonEl.getBoundingClientRect();
    const estimatedHeight = Math.min(340, options.length * 31 + 10);
    const below = window.innerHeight - rect.bottom - 8;
    const placeAbove = below < estimatedHeight && rect.top > estimatedHeight;
    const top = placeAbove
      ? Math.max(8, rect.top - Math.min(estimatedHeight, rect.top - 8) - 3)
      : rect.bottom + 3;
    menuStyle = `left:${rect.left}px;top:${top}px;min-width:${Math.max(rect.width, 220)}px;max-height:${Math.min(340, Math.max(120, window.innerHeight - 16))}px;`;
  }

  async function openMenu(focusSelected = false): Promise<void> {
    open = true;
    updateMenuPosition();
    await tick();
    if (focusSelected) {
      const selected = menuEl?.querySelector<HTMLButtonElement>('[aria-selected="true"]');
      (selected ?? menuEl?.querySelector<HTMLButtonElement>("button"))?.focus();
    }
  }

  function closeMenu(returnFocus = false): void {
    open = false;
    if (returnFocus) buttonEl?.focus();
  }

  function selectValue(next: string): void {
    onChange(next);
    closeMenu(true);
  }

  function onButtonKeyDown(event: KeyboardEvent): void {
    if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      void openMenu(true);
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      closeMenu();
    }
  }

  function onOptionKeyDown(event: KeyboardEvent, index: number): void {
    if (event.key === "Escape") {
      event.preventDefault();
      closeMenu(true);
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const buttons = menuEl ? Array.from(menuEl.querySelectorAll<HTMLButtonElement>("button")) : [];
      const delta = event.key === "ArrowDown" ? 1 : -1;
      const next = (index + delta + buttons.length) % buttons.length;
      buttons[next]?.focus();
      return;
    }
    if (event.key === "Tab") {
      closeMenu();
    }
  }

  $effect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (rootEl && event.target instanceof Node && !rootEl.contains(event.target)) {
        closeMenu();
      }
    };
    const onReposition = () => {
      updateMenuPosition();
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("resize", onReposition);
    window.addEventListener("scroll", onReposition, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("scroll", onReposition, true);
    };
  });
</script>

<div class="hint-select" bind:this={rootEl} {style}>
  <button
    bind:this={buttonEl}
    {id}
    type="button"
    class="hint-select-button"
    aria-label={ariaLabel}
    aria-haspopup="listbox"
    aria-expanded={open}
    data-value={value}
    onclick={() => (open ? closeMenu() : void openMenu())}
    onkeydown={onButtonKeyDown}
    data-hint={buttonHint || undefined}
  >
    <span class="hint-select-value">{current?.label ?? value}</span>
    <span class="hint-select-caret" aria-hidden="true">▾</span>
  </button>
  {#if open}
    <div class="hint-select-menu" bind:this={menuEl} role="listbox" aria-label={ariaLabel} style={menuStyle}>
      {#each options as option, index (option.value)}
        <button
          type="button"
          role="option"
          class={`hint-select-option${option.value === value ? " selected" : ""}`}
          aria-selected={option.value === value}
          data-value={option.value}
          onclick={() => selectValue(option.value)}
          onkeydown={(event) => onOptionKeyDown(event, index)}
          data-hint={option.hint ?? ""}
        >
          {option.label}
        </button>
      {/each}
    </div>
  {/if}
</div>
