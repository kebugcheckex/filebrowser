import Box from "@mui/material/Box";
import { Outlet } from "react-router";
import HeaderBar from "@/components/HeaderBar";
import Notifications from "@/components/Notifications";

export default function Layout() {
  return (
    <Box sx={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
      <HeaderBar />
      <Box component="main" sx={{ flex: 1 }}>
        <Outlet />
      </Box>
      <Notifications />
    </Box>
  );
}
