import { Skeleton } from "@heroui/react";

/** Under a source's header and tabs while one of its pages loads: a press on a tab shows at once. */
export default function SourceLoading() {
  return (
    <div role="status" aria-label="Loading" className="flex flex-col gap-4">
      <Skeleton className="h-24 rounded-2xl" />
      <Skeleton className="h-96 rounded-2xl" />
    </div>
  );
}
