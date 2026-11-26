export enum ORDER_STATUS {
  NEW = 'new',
  PROCESSING = 'processing',
  SHIPPED = 'shipped',
  DELIVERED = 'delivered',
  CANCELLED = 'cancelled',
}

export const ORDER_STATUS_LABELS = {
  [ORDER_STATUS.NEW]: 'Нове',
  [ORDER_STATUS.PROCESSING]: 'В обробці',
  [ORDER_STATUS.SHIPPED]: 'Відправлено',
  [ORDER_STATUS.DELIVERED]: 'Доставлено',
  [ORDER_STATUS.CANCELLED]: 'Скасовано',
};
