"use client";

import { Button, Description, Header, Label, ListBox, Popover, SearchField, Spinner } from "@heroui/react";
import { Hash, Lock, Plus, RefreshCw } from "lucide-react";
import { useDeferredValue, useState } from "react";

/** A Slack channel the picker offers; `member` says OpenDash's bot is in it, the only kind it can post to. */
export interface PickerChannel {
  id: string;
  name: string;
  private: boolean;
  member: boolean;
}

/** How many of those OpenDash isn't in are drawn at once: a big workspace has thousands, a search finds the rest. */
const OTHERS_SHOWN = 50;

/** Matches by name, `#` or not; those starting with what's typed first, then by name. */
function matching(channels: PickerChannel[], q: string): PickerChannel[] {
  const want = q.trim().replace(/^#/, "").toLowerCase();
  if (!want) return channels;
  const at = (c: PickerChannel) => c.name.toLowerCase().indexOf(want);
  return channels
    .filter((c) => at(c) >= 0)
    .sort((a, b) => Number(at(a) !== 0) - Number(at(b) !== 0) || a.name.localeCompare(b.name));
}

/**
 * Adds a Slack channel: a search over the workspace's channels, those OpenDash is in to pick, the rest shown with how
 * to invite it. Refresh reads Slack again for a channel just invited to, without leaving the page.
 */
export function ChannelPicker({
  channels,
  workspace,
  onPick,
  onRefresh,
  more = false,
  isDisabled = false,
}: {
  /** The channels not picked yet, OpenDash's own first. */
  channels: PickerChannel[];
  /** The Slack workspace's name. */
  workspace: string;
  onPick: (channel: PickerChannel) => void;
  /** Reads the channels from Slack again. */
  onRefresh?: () => Promise<void>;
  /** The workspace has more channels than were listed: those OpenDash isn't in may not all be here. */
  more?: boolean;
  isDisabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const found = matching(channels, useDeferredValue(q));
  const mine = found.filter((c) => c.member);
  const others = found.filter((c) => !c.member);
  const shownOthers = others.slice(0, OTHERS_SHOWN);
  const typed = q.trim().replace(/^#/, "");
  const refresh = async () => {
    if (!onRefresh) return;
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };
  const row = (c: PickerChannel) => {
    const Icon = c.private ? Lock : Hash;
    return (
      <ListBox.Item key={c.id} id={c.id} textValue={c.name} isDisabled={!c.member}>
        <Icon className="size-3.5 shrink-0 text-muted" aria-hidden />
        <span className="flex min-w-0 flex-1 flex-col">
          <Label className={`truncate ${c.member ? "" : "text-muted"}`}>{c.name}</Label>
          {c.member ? null : (
            <Description className="truncate text-small text-muted-tertiary">Invite @opendash to post here</Description>
          )}
        </span>
      </ListBox.Item>
    );
  };
  return (
    <Popover
      isOpen={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setQ("");
      }}
    >
      <Button size="sm" variant="ghost" isDisabled={isDisabled}>
        <Plus className="size-3.5" aria-hidden />
        Channel
      </Button>
      <Popover.Content placement="bottom end" className="w-form max-w-full">
        <Popover.Dialog aria-label={`Channels in ${workspace}`} className="flex flex-col gap-1 p-1.5">
          <SearchField aria-label="Find a channel" value={q} onChange={setQ} autoFocus fullWidth>
            <SearchField.Group>
              <SearchField.SearchIcon />
              <SearchField.Input placeholder={`Find a channel in ${workspace}`} />
              <SearchField.ClearButton />
            </SearchField.Group>
          </SearchField>
          {found.length ? (
            <ListBox
              aria-label={`Channels in ${workspace}`}
              className="max-h-80 overflow-y-auto"
              onAction={(key) => {
                const c = channels.find((x) => x.id === String(key));
                if (!c?.member) return;
                onPick(c);
                setOpen(false);
                setQ("");
              }}
            >
              {mine.length ? (
                <ListBox.Section key="mine">
                  <Header className="px-2 pt-2 pb-1 text-small font-medium text-muted-tertiary">OpenDash is in</Header>
                  {mine.map(row)}
                </ListBox.Section>
              ) : null}
              {shownOthers.length ? (
                <ListBox.Section key="others">
                  <Header className="px-2 pt-2 pb-1 text-small font-medium text-muted-tertiary">
                    Invite OpenDash first
                  </Header>
                  {shownOthers.map(row)}
                </ListBox.Section>
              ) : null}
            </ListBox>
          ) : (
            <p className="px-2 py-3 text-small text-muted-tertiary">
              {!typed
                ? "No channels to add."
                : more
                  ? `No channel called "#${typed}" listed. A big workspace lists every channel OpenDash is in, not every other.`
                  : `No channel called "#${typed}".`}
            </p>
          )}
          {others.length > shownOthers.length ? (
            <p className="px-2 pb-1 text-small text-muted-tertiary">
              {others.length - shownOthers.length}
              {more ? "+" : ""} more OpenDash isn't in. Type to find one.
            </p>
          ) : null}
          <div className="flex items-center gap-2 border-t border-border px-2 pt-2 pb-1 text-small text-muted-tertiary">
            <span className="min-w-0 flex-1">
              {mine.length || typed
                ? "Missing one? /invite @opendash there, then refresh."
                : "OpenDash posts where it's a member: /invite @opendash in a channel, then refresh."}
            </span>
            {onRefresh ? (
              <Button
                size="sm"
                variant="ghost"
                onPress={refresh}
                isDisabled={refreshing}
                aria-label="Refresh the channels from Slack"
              >
                {refreshing ? <Spinner size="sm" /> : <RefreshCw className="size-3.5" aria-hidden />}
                Refresh
              </Button>
            ) : null}
          </div>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}
