import { redirect } from "next/navigation";

export default function StockIndexRedirect() {
  redirect("/explore/stock");
}
