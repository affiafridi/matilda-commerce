import { missing } from '@/lib/seo';

/** Unknown addresses: a redirect staff set up, else the shop's own "not found", with its header. */
export default async function Unknown() {
  await missing();
}
