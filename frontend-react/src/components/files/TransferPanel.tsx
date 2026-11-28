import Box from "@mui/material/Box";
import LinearProgress from "@mui/material/LinearProgress";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";
import { useTranslation } from "react-i18next";
import useNumbers from "@/components/files/properties/useNumbers";
import { useTransferStore, type Transfer } from "@/stores/transfer";

function TransferRow({ transfer }: { transfer: Transfer }) {
  const { t } = useTranslation();
  const { number } = useNumbers();
  const title = t(
    transfer.action === "move" ? "transfer.moving" : "transfer.copying",
    { count: transfer.total, n: number(transfer.total) }
  );
  const detail =
    transfer.name ??
    t("transfer.done", {
      done: number(transfer.done),
      total: number(transfer.total),
    });

  return (
    <Box role="status">
      <Box sx={{ px: 2, py: 1 }}>
        <Typography variant="subtitle2" noWrap>
          {title}
        </Typography>
        <Typography
          variant="caption"
          color="text.secondary"
          noWrap
          component="div"
          title={transfer.name}
        >
          {detail}
        </Typography>
      </Box>
      {/* One request moves each item, with no progress of its own, so the
          bar only says that something is happening. */}
      <LinearProgress aria-label={title} />
    </Box>
  );
}

/**
 * The copies and moves the server is still working on, which can take a
 * while when it has to copy the files to another volume.
 */
export default function TransferPanel() {
  const transfers = useTransferStore((state) => state.transfers);
  if (transfers.length === 0) return null;

  return (
    <Paper
      elevation={6}
      sx={{ width: { xs: "calc(100vw - 32px)", sm: 380 }, overflow: "hidden" }}
    >
      {transfers.map((transfer) => (
        <TransferRow key={transfer.id} transfer={transfer} />
      ))}
    </Paper>
  );
}
