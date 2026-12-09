import { ModalController } from '@ionic/angular';
import { Profile, Task } from '../core/models';
import { TaskDetailComponent } from './task-detail.component';
import { TaskFormComponent } from './task-form.component';

export async function openTask(modal: ModalController, task: Task, people: Profile[]) {
  // On a wide screen the work opens on the right, next to the list, as on V13; on a phone it fills the screen.
  const m = await modal.create({ component: TaskDetailComponent, componentProps: { task, people }, cssClass: 'side-panel', showBackdrop: true });
  await m.present(); return m.onDidDismiss();
}
export async function newTask(modal: ModalController, buildingId: string | null) {
  const m = await modal.create({ component: TaskFormComponent, componentProps: { buildingId } });
  await m.present(); const r = await m.onDidDismiss<Task>(); return r.role === 'saved' ? r.data ?? null : null;
}
