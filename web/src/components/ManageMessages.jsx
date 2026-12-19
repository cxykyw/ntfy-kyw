import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  Chip,
  CircularProgress,
  Container,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Divider,
  FormControlLabel,
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
  Snackbar,
  Stack,
  Typography,
} from "@mui/material";
import * as React from "react";
import { useContext, useEffect, useMemo, useState } from "react";
import RefreshIcon from "@mui/icons-material/Refresh";
import DeleteIcon from "@mui/icons-material/Delete";
import { useOutletContext } from "react-router-dom";
import { useTranslation } from "react-i18next";
import api from "../app/Api";
import config from "../app/config";
import session from "../app/Session";
import { formatBytes, formatDateTime, topicDisplayName } from "../app/utils";
import { Role } from "../app/AccountApi";
import AccountContext from "./AccountContext";

const itemKey = (group, message) => `${group.subscription.id}:${message.id}`;

// ManageMessages lists the messages and attachments stored server-side per local subscription and
// lets an administrator delete them for real. Deleting sends DELETE /<topic>/<sequence-id>; our
// patched server removes the message row and attachment immediately, then broadcasts message_delete.
const ManageMessages = () => {
  const { t } = useTranslation();
  const { subscriptions } = useOutletContext();
  const { account } = useContext(AccountContext);
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("all");
  const [selected, setSelected] = useState(new Set());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [snack, setSnack] = useState("");
  const [refreshTick, setRefreshTick] = useState(0);

  const isAdmin = account?.role === Role.ADMIN;
  const localSubscriptions = useMemo(
    () => (subscriptions || []).filter((s) => s.baseUrl === config.base_url),
    [subscriptions],
  );
  const topicKey = localSubscriptions
    .map((s) => s.topic)
    .sort()
    .join("\u0000");

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!account || !isAdmin || !topicKey) {
        if (!cancelled) {
          setGroups([]);
          setLoading(false);
        }
        return;
      }
      if (!cancelled) {
        setLoading(true);
        setError("");
      }
      try {
        const results = [];
        for (const subscription of localSubscriptions) {
          // eslint-disable-next-line no-await-in-loop
          const messages = await api.poll(subscription.baseUrl, subscription.topic, "all");
          if (cancelled) {
            return;
          }
          results.push({
            subscription,
            messages: messages.filter((m) => m.event === "message").sort((a, b) => b.time - a.time),
          });
        }
        if (!cancelled) {
          setGroups(results);
        }
      } catch (e) {
        if (!cancelled) {
          setError(e?.message || String(e));
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };
    load();
    return () => {
      cancelled = true;
    };
    // localSubscriptions is derived from topicKey plus metadata such as displayName, which does not affect the polled messages.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account, isAdmin, topicKey, refreshTick]);

  useEffect(() => {
    setSelected(new Set());
  }, [filter]);

  const visibleItems = useMemo(
    () =>
      groups.flatMap((group) =>
        group.messages
          .filter((m) => (filter === "files" ? Boolean(m.attachment?.url) : true))
          .map((message) => ({ group, message, key: itemKey(group, message) })),
      ),
    [groups, filter],
  );

  const selectedItems = useMemo(
    () =>
      groups
        .flatMap((group) => group.messages.map((message) => ({ group, message, key: itemKey(group, message) })))
        .filter((item) => selected.has(item.key)),
    [groups, selected],
  );

  const selectAllVisible = () => {
    setSelected((prev) => {
      const next = new Set(prev);
      const keys = visibleItems.map((item) => item.key);
      if (keys.length > 0 && keys.every((key) => next.has(key))) {
        keys.forEach((key) => next.delete(key));
      } else {
        keys.forEach((key) => next.add(key));
      }
      return next;
    });
  };

  const toggle = (key) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const handleDelete = async () => {
    if (selectedItems.length === 0 || deleting) {
      return;
    }
    setDeleting(true);
    let ok = 0;
    let fail = 0;
    for (const item of selectedItems) {
      try {
        // eslint-disable-next-line no-await-in-loop
        await api.deleteMessage(
          item.group.subscription.baseUrl,
          item.group.subscription.topic,
          item.message.sequence_id || item.message.id,
        );
        ok += 1;
      } catch (e) {
        console.error(`[ManageMessages] Failed to delete ${item.key}`, e);
        fail += 1;
      }
    }
    setDeleting(false);
    setConfirmOpen(false);
    setSelected(new Set());
    setRefreshTick((value) => value + 1);
    setSnack(fail > 0 ? t("manage_delete_partial", { ok, fail }) : t("manage_delete_success", { count: ok }));
  };

  if (!session.exists()) {
    return (
      <Container maxWidth="md" sx={{ py: 3 }}>
        <Alert severity="warning">{t("manage_login_required")}</Alert>
      </Container>
    );
  }
  if (!account) {
    return (
      <Container maxWidth="md" sx={{ py: 3 }}>
        <CircularProgress />
      </Container>
    );
  }
  if (!isAdmin) {
    return (
      <Container maxWidth="md" sx={{ py: 3 }}>
        <Alert severity="error">{t("manage_only_admin")}</Alert>
      </Container>
    );
  }

  const visibleSelectedCount = visibleItems.filter((item) => selected.has(item.key)).length;
  const allVisibleSelected = visibleItems.length > 0 && visibleSelectedCount === visibleItems.length;
  const someVisibleSelected = visibleSelectedCount > 0 && !allVisibleSelected;

  return (
    <Container maxWidth="md" sx={{ py: 2 }}>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} alignItems="flex-start" sx={{ mb: 2 }}>
        <Box sx={{ flexGrow: 1, minWidth: 0 }}>
          <Typography variant="h5" sx={{ fontWeight: 600, lineHeight: 1.3 }}>
            {t("manage_title")}
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            {t("manage_description")}
          </Typography>
        </Box>
        <Button
          size="small"
          variant="outlined"
          startIcon={<RefreshIcon />}
          onClick={() => setRefreshTick((value) => value + 1)}
          disabled={loading}
          sx={{ flexShrink: 0, whiteSpace: "nowrap", height: 32 }}
        >
          {t("manage_refresh")}
        </Button>
      </Stack>
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 1,
          mb: 2,
        }}
      >
        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
          <Chip
            label={t("manage_filter_all")}
            color={filter === "all" ? "primary" : "default"}
            onClick={() => setFilter("all")}
            sx={{ height: 32 }}
          />
          <Chip
            label={t("manage_filter_files")}
            color={filter === "files" ? "primary" : "default"}
            onClick={() => setFilter("files")}
            sx={{ height: 32 }}
          />
        </Stack>
        <Stack direction="row" spacing={1} alignItems="center" useFlexGap sx={{ ml: "auto", flexWrap: "wrap" }}>
          <FormControlLabel
            control={
              <Checkbox
                size="small"
                checked={allVisibleSelected}
                indeterminate={someVisibleSelected}
                onChange={selectAllVisible}
                disabled={visibleItems.length === 0}
                sx={{ p: 0.5 }}
              />
            }
            label={<Typography variant="body2">{t("manage_select_all")}</Typography>}
            sx={{ m: 0, mr: 0.5, whiteSpace: "nowrap" }}
          />
          <Button
            size="small"
            variant="contained"
            color="error"
            startIcon={<DeleteIcon />}
            disabled={selectedItems.length === 0 || deleting}
            onClick={() => setConfirmOpen(true)}
            sx={{ whiteSpace: "nowrap", height: 32 }}
          >
            {t("manage_delete_selected", { count: selectedItems.length })}
          </Button>
        </Stack>
      </Box>
      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {t("manage_load_error", { error })}
        </Alert>
      )}
      {loading && groups.length === 0 && (
        <Stack alignItems="center" spacing={1} sx={{ py: 4 }}>
          <CircularProgress />
          <Typography variant="body2">{t("manage_loading")}</Typography>
        </Stack>
      )}
      {!loading && localSubscriptions.length === 0 && (
        <Alert severity="info">{t("manage_no_local_subscriptions")}</Alert>
      )}
      {groups.map((group) => {
        const groupItems = visibleItems.filter((item) => item.group === group);
        const groupKeys = groupItems.map((item) => item.key);
        const groupSelectedCount = groupKeys.filter((key) => selected.has(key)).length;
        const allGroupSelected = groupKeys.length > 0 && groupSelectedCount === groupKeys.length;
        const someGroupSelected = groupSelectedCount > 0 && !allGroupSelected;
        const toggleGroup = () => {
          setSelected((prev) => {
            const next = new Set(prev);
            if (allGroupSelected) {
              groupKeys.forEach((key) => next.delete(key));
            } else {
              groupKeys.forEach((key) => next.add(key));
            }
            return next;
          });
        };
        const visibleGroupItems = group.messages.filter((m) => (filter === "files" ? Boolean(m.attachment?.url) : true));
        return (
          <Card key={group.subscription.id} sx={{ mb: 2 }}>
            <CardContent sx={{ pb: 0.5, pt: 1.5 }}>
              <Stack direction="row" alignItems="center" spacing={1}>
                <Checkbox
                  size="small"
                  checked={allGroupSelected}
                  indeterminate={someGroupSelected}
                  onChange={toggleGroup}
                  disabled={groupKeys.length === 0}
                  sx={{ p: 0.5 }}
                />
                <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                  <Typography variant="subtitle1" sx={{ fontWeight: 600 }} noWrap>
                    {topicDisplayName(group.subscription)}
                  </Typography>
                  <Typography variant="body2" color="text.secondary" noWrap>
                    /{group.subscription.topic} · {visibleGroupItems.length}
                  </Typography>
                </Box>
              </Stack>
            </CardContent>
            {visibleGroupItems.length === 0 ? (
              <Typography variant="body2" color="text.secondary" sx={{ px: 2, pb: 2 }}>
                {t("manage_no_messages")}
              </Typography>
            ) : (
              <List dense disablePadding>
                {visibleGroupItems.map((m) => {
                  const key = itemKey(group, m);
                  const isFile = Boolean(m.attachment?.url);
                  const primary = isFile
                    ? `${m.attachment.name} (${formatBytes(m.attachment.size || 0)})`
                    : m.title
                      ? `${m.title} · ${m.message}`
                      : m.message;
                  return (
                    <React.Fragment key={m.id}>
                      <ListItem disableGutters sx={{ alignItems: "flex-start", px: 2, py: 0.5 }}>
                        <ListItemIcon sx={{ minWidth: 32, mt: 0.25 }}>
                          <Checkbox size="small" checked={selected.has(key)} onChange={() => toggle(key)} sx={{ p: 0.5 }} />
                        </ListItemIcon>
                        <ListItemText
                          primary={
                            <Stack direction="row" spacing={1} alignItems="center" sx={{ minWidth: 0 }}>
                              <Chip
                                label={isFile ? t("manage_file") : t("manage_message")}
                                size="small"
                                variant="outlined"
                              />
                              <Typography variant="body2" sx={{ wordBreak: "break-word" }}>
                                {primary}
                              </Typography>
                            </Stack>
                          }
                          secondary={`${formatDateTime(m.time)}${
                            m.expires ? ` · ${t("manage_expires", { date: formatDateTime(m.expires) })}` : ""
                          }`}
                        />
                      </ListItem>
                      <Divider component="li" />
                    </React.Fragment>
                  );
                })}
              </List>
            )}
          </Card>
        );
      })}
      <Dialog open={confirmOpen} onClose={() => !deleting && setConfirmOpen(false)}>
        <DialogTitle>{t("manage_delete_confirm_title")}</DialogTitle>
        <DialogContent>
          <DialogContentText>
            {t("manage_delete_confirm_text", { count: selectedItems.length })}
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmOpen(false)} disabled={deleting}>
            {t("manage_cancel")}
          </Button>
          <Button onClick={handleDelete} color="error" variant="contained" disabled={deleting}>
            {deleting ? t("manage_deleting") : t("manage_delete_confirm_button")}
          </Button>
        </DialogActions>
      </Dialog>
      <Snackbar open={Boolean(snack)} autoHideDuration={4000} onClose={() => setSnack("")} message={snack} />
    </Container>
  );
};

export default ManageMessages;
