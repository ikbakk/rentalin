"use client"

import { Link2 } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { requirePublicEnv } from "@/lib/public-env.mjs"

const frontendOrigin = requirePublicEnv(process.env.NEXT_PUBLIC_FRONTEND_URL, "NEXT_PUBLIC_FRONTEND_URL")

export function CopyTrackingLink({ token }: { token?: string }) {
  if (!token) return null

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${frontendOrigin}/booking/${token}`)
      toast.success("Tracking link copied")
    } catch {
      toast.error("Failed to copy link")
    }
  }

  return (
    <Button variant="outline" size="sm" onClick={copy} className="w-full gap-2">
      <Link2 className="size-4" />
      Copy tracking link
    </Button>
  )
}
