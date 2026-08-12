/**
 * Task queues are the physical form of the layer/context boundaries on the
 * diagram: crossing one requires naming it explicitly.
 */
export const TASK_QUEUES = {
  /** Application-services layer ("TaskQueue: Apps" on the diagram). */
  apps: 'apps',
  /** RichDomainModel bounded context ("TaskQueue: DomainModelBoundedContext"). */
  banking: 'banking-context',
} as const;
