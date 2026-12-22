type ModalEscapeEntry = {
  id: symbol;
  onEscape?: () => void;
};

const modalEscapeStack: ModalEscapeEntry[] = [];

export function registerModalEscape(onEscape?: () => void): () => void {
  const id = Symbol("modal-escape");
  modalEscapeStack.push({ id, onEscape });
  return () => {
    const index = modalEscapeStack.findIndex((entry) => entry.id === id);
    if (index >= 0) modalEscapeStack.splice(index, 1);
  };
}

export function hasOpenModalInStack(): boolean {
  return modalEscapeStack.length > 0;
}

export function dismissTopModalOnEscape(): boolean {
  const top = modalEscapeStack[modalEscapeStack.length - 1];
  if (!top) return false;
  top.onEscape?.();
  return true;
}
