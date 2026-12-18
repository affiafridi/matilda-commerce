'use client';

import { useParams } from 'next/navigation';
import { ReportScreen } from '@/components/reports/report-screen';

export default function Page() {
  const { report } = useParams<{ report: string }>();
  return <ReportScreen reportKey={report} />;
}
