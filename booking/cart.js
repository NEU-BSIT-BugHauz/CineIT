(() => {
  const client = window.cineitSupabase;
  async function customer() {
    if (!client) return null;
    const {data,error} = await client.auth.getUser();
    if (error || !data?.user || data.user.is_anonymous) return null;
    const access = await client.rpc("account_access_allowed");
    if (access.error || access.data !== true) return null;
    const admin = await client.from("admin_members").select("user_id").eq("user_id",data.user.id).maybeSingle();
    if (admin.error || admin.data) return null;
    return data.user;
  }
  async function read(user) {
    const {data,error} = await client.from("customer_cart_items").select("id,booking").eq("user_id",user.id).order("created_at");
    if (error) throw error;
    return data;
  }
  async function remove(user,id) {
    const {error} = await client.from("customer_cart_items").delete().eq("user_id",user.id).eq("id",id);
    if (error) throw error;
  }
  async function add(user, booking) {
    const items = await read(user);
    if (items.length >= 20) throw new Error("Cart limit is 20 bookings.");
    const same = item => ["movieTitle","cinema","format","date","time"].every(k => item.booking[k] === booking[k]);
    if (items.some(item => same(item) && item.booking.seats.some(seat => booking.seats.includes(seat)))) throw new Error("These seats overlap with a booking already in your cart.");
    const {error} = await client.from("customer_cart_items").insert({user_id:user.id,booking});
    if (error) throw error;
  }
  const total = booking => Number(booking.ticketSubtotal || 0) + Number(booking.snacksSubtotal || 0) + 25;
  window.cineitCart = {customer,read,remove,add,total};
})();