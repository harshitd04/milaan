"use client";
import { orderFor } from "@/lib/checks";
import { day, money } from "@/lib/format";
import { docLink, go, useData } from "./data";
import { Jobs } from "./Jobs";

export function Orders({ pick }: { pick: () => void }) {
  const { docs } = useData();
  const linked = docs.map((doc) => ({ doc, order: orderFor(doc, docs) }));
  const orders = docs.filter((d) => d.data.type === "purchase_order");
  const loose = linked.filter(({ doc, order }) => doc.data.type === "delivery_note" && !order).map(({ doc }) => doc);
  const names = (list: typeof docs) => list.map((d, i) => <span key={d.id}>{i > 0 && ", "}<a href={docLink(d.id)} onClick={(e) => e.stopPropagation()}>{d.data.number ?? "No number"}</a></span>);

  if (!orders.length && !loose.length) return <><Jobs /><div className="empty"><h1>Drop purchase orders and delivery notes here</h1><div><button className="btn main" onClick={pick}>Choose files</button></div></div></>;
  return (
    <>
      <div className="lead"><h1>{orders.length} {orders.length === 1 ? "order" : "orders"}</h1></div>
      <Jobs />
      <div className="list-scroll"><table className="list">
        <thead><tr><th>Supplier</th><th>Order</th><th>Date</th><th>Delivery notes</th><th>Bills</th><th className="num">Total</th></tr></thead>
        <tbody>
          {orders.map((order) => {
            const own = linked.filter((l) => l.order?.id === order.id && l.doc.id !== order.id).map((l) => l.doc);
            return (
              <tr key={order.id} data-open onClick={() => go(`doc/${order.id}`)}>
                <td>{order.data.supplier.name}</td><td className="nowrap"><a href={docLink(order.id)}>{order.data.number}</a></td><td className="nowrap">{day(order.data.date)}</td>
                <td>{names(own.filter((d) => d.data.type === "delivery_note"))}</td><td>{names(own.filter((d) => d.data.type === "invoice"))}</td><td className="num">{money(order.data.total, order.data.currency)}</td>
              </tr>
            );
          })}
          {loose.map((note) => <tr key={note.id} data-open onClick={() => go(`doc/${note.id}`)}><td>{note.data.supplier.name}</td><td><span className="tag caution">No order</span></td><td className="nowrap">{day(note.data.date)}</td><td>{names([note])}</td><td /><td /></tr>)}
        </tbody>
      </table></div>
    </>
  );
}
