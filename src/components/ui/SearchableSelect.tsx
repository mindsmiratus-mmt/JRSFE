"use client"

import { useState, useMemo } from "react"
import { Plus, X } from "lucide-react"
import {
    Select,
    SelectTrigger,
    SelectContent,
    SelectItem,
} from "@/components/ui/select"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

export interface OptionType {
    value: string | number
    label: string
}

interface Props {
    options: OptionType[]
    value?: string | number
    placeholder?: string
    onChange: (value: string | number | undefined) => void
    disabled?: boolean
    allowCustomValue?: boolean
    /** Shows a "+" button joined to the right of the field (e.g. "Add new category"). */
    onAdd?: () => void
    addLabel?: string
    /** Text under the search box while the list is empty and nothing is typed. */
    emptyMessage?: string
}

/** Value used for the "use what I typed" row, so it can never clash with a real option. */
const CUSTOM_PREFIX = "__custom__:"

export function SearchableSelect({
    options,
    value,
    placeholder,
    onChange,
    disabled = false,
    allowCustomValue = false,
    onAdd,
    addLabel = "Add new",
    emptyMessage = "No results found",
}: Props) {
    // Values typed and used in this field, kept so their label shows even when not in `options`.
    const [typed, setTyped] = useState<OptionType[]>([])
    const localOptions = useMemo(
        () => [...options, ...typed.filter((t) => !options.some((o) => String(o.value) === String(t.value)))],
        [options, typed]
    )
    const [search, setSearch] = useState("")
    const [open, setOpen] = useState(false)

    const add = () => {
        setOpen(false)
        setSearch("")
        onAdd?.()
    }

    const selectedLabel =
        localOptions.find((o) => String(o.value) === String(value))?.label ||
        (allowCustomValue && value ? String(value) : undefined)

    const term = search.trim()
    const filteredOptions = localOptions.filter((o) =>
        typeof o.label === "string" ? o.label.toLowerCase().includes(term.toLowerCase()) : false
    )
    // A typed value that is not exactly an existing option (case ignored) can be used as a new value,
    // even when it partly matches others (typing "RING" while "RINGS" exists).
    const exactMatch = localOptions.find(
        (o) => String(o.label).toLowerCase() === term.toLowerCase() || String(o.value).toLowerCase() === term.toLowerCase()
    )
    const canUseTyped = allowCustomValue && term.length > 0 && !exactMatch
    const legacyTyped = !allowCustomValue && !onAdd && filteredOptions.length === 0 && term.length > 0

    const choose = (v: string) => {
        if (disabled) return
        if (v.startsWith(CUSTOM_PREFIX)) {
            const custom = v.slice(CUSTOM_PREFIX.length)
            setTyped((prev) => [...prev, { value: custom, label: custom }])
            onChange(custom)
        } else {
            onChange(v)
        }
        setSearch("")
    }

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        // Prevent Radix Select from closing immediately when hitting Enter inside the input
        if (e.key === "Enter") {
            e.preventDefault()
            e.stopPropagation()
            if (!allowCustomValue || !term) return
            // Enter picks the existing spelling when the typed text matches one; otherwise the typed text.
            if (exactMatch) choose(String(exactMatch.value))
            else choose(CUSTOM_PREFIX + term)
        }
    }

    const showClear = !!value && !disabled

    return (
        <div className="relative flex w-full min-w-0">
            <Select
                value={value ? String(value) : ""}
                onValueChange={choose}
                open={open}
                // Clear the search when the dropdown closes (outside click, Escape).
                onOpenChange={(isOpen) => {
                    setOpen(isOpen)
                    if (!isOpen) setSearch("")
                }}
                disabled={disabled}
            >
                {/* trigger: the arrow sits at the right edge; room for the clear button is kept only while it shows */}
                <SelectTrigger
                    className={cn(
                        "relative min-w-0 flex-1 bg-white",
                        onAdd && "rounded-r-none",
                        disabled && "opacity-60 cursor-not-allowed"
                    )}
                >
                    <span className={cn("min-w-0 flex-1 truncate text-left text-sm", showClear && "pr-5", disabled && "text-muted-foreground")}>
                        {selectedLabel || <span className="text-muted-foreground">{placeholder}</span>}
                    </span>
                </SelectTrigger>

                {/* clear button, just left of the arrow */}
                {showClear && (
                    <button
                        type="button"
                        aria-label="Clear"
                        onClick={(e) => {
                            e.preventDefault()
                            e.stopPropagation()
                            onChange(undefined)
                            setSearch("")
                        }}
                        className={cn(
                            "absolute top-1/2 -translate-y-1/2 z-20 rounded-full bg-white p-0.5 text-gray-400 hover:text-gray-600",
                            onAdd ? "right-[3.25rem]" : "right-8"
                        )}
                    >
                        <X size={14} />
                    </button>
                )}

                {/* dropdown */}
                {!disabled && (
                    <SelectContent position="popper" className="z-[9999]">
                        {/* search input */}
                        <div
                            className="sticky top-0 z-10 bg-popover px-2 py-2 border-b"
                            onKeyDown={(e) => e.stopPropagation()}
                            onClick={(e) => e.stopPropagation()}
                            // Prevent focus from being stolen back by the modal
                            onPointerDown={(e) => e.stopPropagation()}
                        >
                            <Input
                                placeholder={allowCustomValue ? "Search or type new…" : "Search…"}
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                onKeyDown={handleKeyDown}
                                className="h-8"
                                autoFocus
                            />
                        </div>

                        {/* list */}
                        <div className="max-h-[250px] overflow-y-auto mt-1">
                            {canUseTyped && (
                                <SelectItem key="__custom" value={CUSTOM_PREFIX + term} className="text-sm text-blue-700">
                                    <span className="inline-flex items-center gap-1">
                                        <Plus className="h-3.5 w-3.5" /> Use “{term}” (new)
                                    </span>
                                </SelectItem>
                            )}
                            {filteredOptions.map((item) => (
                                <SelectItem key={item.value} value={String(item.value)}>
                                    {item.label}
                                </SelectItem>
                            ))}
                            {/* Unchanged legacy behaviour for the other screens: with no match, the typed text can be picked. */}
                            {/* (Not for lists with an Add button: those are master lists where only real entries count.) */}
                            {legacyTyped && (
                                <SelectItem key="__legacy" value={term} className="text-sm">
                                    {term}
                                </SelectItem>
                            )}
                            {filteredOptions.length === 0 && !canUseTyped && !legacyTyped && (
                                <div className="px-3 py-4 text-sm text-center text-muted-foreground">
                                    {term ? "No results found" : emptyMessage}
                                </div>
                            )}
                        </div>

                        {onAdd && (
                            <div className="sticky bottom-0 border-t bg-popover p-1">
                                <button
                                    type="button"
                                    className="flex w-full items-center gap-1.5 rounded-sm px-2 py-1.5 text-sm text-[#8a6d1d] hover:bg-accent"
                                    onPointerDown={(e) => e.stopPropagation()}
                                    onClick={(e) => {
                                        e.stopPropagation()
                                        add()
                                    }}
                                >
                                    <Plus className="h-4 w-4" /> {addLabel}
                                </button>
                            </div>
                        )}
                    </SelectContent>
                )}
            </Select>

            {/* "+" joined to the field: same height and border, no gap */}
            {onAdd && (
                <button
                    type="button"
                    title={addLabel}
                    aria-label={addLabel}
                    disabled={disabled}
                    onClick={add}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-r-md border border-l-0 border-input bg-white text-gray-600 hover:bg-gray-50 hover:text-gray-900 disabled:opacity-60"
                >
                    <Plus className="h-4 w-4" />
                </button>
            )}
        </div>
    )
}
