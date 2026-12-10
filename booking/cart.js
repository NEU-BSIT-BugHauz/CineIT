(() => {
  const client = window.cineitSupabase;
  async function customer() {
    if (!client) return null;
    const {data,error} = await client.auth.getUser();
    if (error || !data?.user) return null;
    const access = await client.rpc("account_access_allowed");
    if (access.error || access.data !== true) return null;
    const admin = await client.from("admin_members").select("user_id").eq("user_id",data.user.id).maybeSingle();
    if (admin.error || admin.data) return null;
    return data.user;
  }
  const key = user => "cineit-cart-v1:" + user.id;
  function read(user) {
    const items = JSON.parse(localStorage.getItem(key(user)) || "[]");
    if (!Array.isArray(items)) throw new Error("Invalid cart");
    return items;
  }
  function write(user, items) { localStorage.setItem(key(user), JSON.stringify(items)); }
  function add(user, booking) {
    const items = read(user);
    if (items.length >= 20) throw new Error("Cart limit is 20 bookings.");
    const same = item => ["movieTitle","cinema","format","date","time"].every(k => item.booking[k] === booking[k]);
    if (items.some(item => same(item) && item.booking.seats.some(seat => booking.seats.includes(seat)))) throw new Error("These seats overlap with a booking already in your cart.");
    items.push({id:crypto.randomUUID(),booking});
    write(user,items);
  }
  const total = booking => Number(booking.ticketSubtotal || 0) + Number(booking.snacksSubtotal || 0) + 25;
  window.cineitCart = {customer,read,write,add,total};
})();