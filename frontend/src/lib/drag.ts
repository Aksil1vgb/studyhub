import { KeyboardSensor, PointerSensor, useSensor, useSensors, type Announcements, type UniqueIdentifier } from '@dnd-kit/core'
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable'

export function useDragSensors() {
  return useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
}

export const dragInstructions = {
  draggable: 'Appuie sur Espace pour saisir l’élément, sur les flèches pour le déplacer, puis sur Espace pour le déposer. Échap annule.',
}

/** Messages lus par les lecteurs d'écran pendant un déplacement. */
export function dragAnnouncements(nameOf: (id: UniqueIdentifier) => string): Announcements {
  return {
    onDragStart: ({ active }) => `${nameOf(active.id)} est saisi.`,
    onDragOver: ({ active, over }) => (over ? `${nameOf(active.id)} est à la place de ${nameOf(over.id)}.` : undefined),
    onDragEnd: ({ active }) => `${nameOf(active.id)} est déposé.`,
    onDragCancel: ({ active }) => `Déplacement de ${nameOf(active.id)} annulé.`,
  }
}
