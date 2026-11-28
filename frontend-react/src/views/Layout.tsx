import Box from "@mui/material/Box";
import { Outlet } from "react-router";
import HeaderBar from "@/components/HeaderBar";
import Notifications from "@/components/Notifications";
import TransferPanel from "@/components/files/TransferPanel";
import UploadPanel from "@/components/files/UploadPanel";

export default function Layout() {
  return (
    <Box sx={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
      <HeaderBar />
      <Box component="main" sx={{ flex: 1 }}>
        <Outlet />
      </Box>
      {/* The progress of the work that goes on while the user browses. */}
      <Box
        sx={{
          position: "fixed",
          right: 16,
          bottom: 16,
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-end",
          gap: 1,
          zIndex: (theme) => theme.zIndex.snackbar - 1,
        }}
      >
        <TransferPanel />
        <UploadPanel />
      </Box>
      <Notifications />
    </Box>
  );
}
