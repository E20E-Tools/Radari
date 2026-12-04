import { cn } from "@/lib/utils";

function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("animate-pulse rounded-md motion-reduce:animate-none bg-primary/10", className)}
      {...props}
    />
  );
}

export { Skeleton };
