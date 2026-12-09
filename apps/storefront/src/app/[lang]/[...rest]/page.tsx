import { notFound } from 'next/navigation';

/** Unknown addresses inside the shop show the shop's own "not found", with its header. */
export default function Unknown() {
  notFound();
}
